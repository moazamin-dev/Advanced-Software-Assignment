import { Inject, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import type {
  AccountQueryPort,
  AuditWriter,
  CaptureInput,
  ClockPort,
  CommissionInput,
  HoldInput,
  PostTopUpInput,
  ReleaseInput,
  TransactionRunner,
  WalletLedgerPort,
} from '../../common/contracts/ports';
import type { LedgerRepository, NewLedgerEntry } from '../../common/contracts/repositories';
import {
  ACCOUNT_QUERY_PORT,
  AUDIT_WRITER,
  CLOCK_PORT,
  LEDGER_REPOSITORY,
  TRANSACTION_RUNNER,
} from '../../common/contracts/tokens';
import type {
  AuditActor,
  BalanceSnapshot,
  Id,
  LedgerEntryView,
} from '../../common/contracts/views';
import {
  DuplicateLedgerPostingError,
  InsufficientAvailableBalanceError,
  InsufficientHeldBalanceError,
  InvalidLedgerAmountError,
  LedgerIdempotencyMismatchError,
} from '../../common/errors/errors';
import { Money } from '../../common/money/money';
import { LEDGER_AUDIT_ACTION, LEDGER_SIGN_MATRIX } from './ledger.constants';

@Injectable()
export class LedgerService implements WalletLedgerPort {
  constructor(
    @Inject(LEDGER_REPOSITORY)
    private readonly ledger: LedgerRepository,
    @Optional()
    @Inject(ACCOUNT_QUERY_PORT)
    private readonly accounts: AccountQueryPort | undefined,
    @Inject(AUDIT_WRITER)
    private readonly audit: AuditWriter,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
    @Optional()
    @Inject(CLOCK_PORT)
    private readonly clock?: ClockPort,
  ) {}

  async postTopUp(input: PostTopUpInput, manager?: EntityManager): Promise<LedgerEntryView[]> {
    this.assertPositiveAmount(input.amount);
    const direction = input.direction ?? 'CREDIT';
    const signed = direction === 'DEBIT' ? input.amount.negated() : input.amount;

    const planned: NewLedgerEntry[] = [
      {
        walletId: input.walletId,
        type: LedgerEntryType.TOP_UP,
        bucket: LedgerBucket.AVAILABLE,
        amount: signed.toString(),
        currency: Money.CURRENCY,
        reference: input.reference,
        idempotencyKey: input.idempotencyKey,
      },
    ];

    return this.inTx(manager, async (m) => {
      const replayed = await this.assertIdempotent(
        input.idempotencyKey,
        input.walletId,
        planned,
        m,
      );
      if (replayed) {
        return replayed;
      }

      const before = await this.getBalances(input.walletId, m);
      if (direction === 'DEBIT' && before.available.lt(input.amount)) {
        throw new InsufficientAvailableBalanceError();
      }

      const inserted = await this.insert(planned, m);
      const after = await this.getBalances(input.walletId, m);

      await this.writeAudit(
        {
          reference: input.reference,
          type: LedgerEntryType.TOP_UP,
          walletId: input.walletId,
          amount: signed,
          actor: input.actor,
          triggerSource: input.triggerSource,
          reason: input.reason,
        },
        before,
        after,
        m,
      );

      return inserted;
    });
  }

  async hold(input: HoldInput, manager?: EntityManager): Promise<LedgerEntryView[]> {
    return this.postMatrixEntry(LedgerEntryType.HOLD, input, 'AVAILABLE', manager);
  }

  async release(input: ReleaseInput, manager?: EntityManager): Promise<LedgerEntryView[]> {
    return this.postMatrixEntry(LedgerEntryType.RELEASE, input, 'HELD', manager);
  }

  async capture(input: CaptureInput, manager?: EntityManager): Promise<LedgerEntryView[]> {
    return this.postMatrixEntry(LedgerEntryType.CAPTURE, input, 'HELD', manager);
  }

  async creditCommission(
    input: CommissionInput,
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]> {
    return this.postMatrixEntry(LedgerEntryType.COMMISSION, input, 'NONE', manager);
  }

  async getBalances(walletId: Id, manager?: EntityManager): Promise<BalanceSnapshot> {
    const sums = await this.ledger.sumByBucket(walletId, manager);
    return {
      available: Money.from(sums[LedgerBucket.AVAILABLE] ?? '0.00'),
      held: Money.from(sums[LedgerBucket.HELD] ?? '0.00'),
      currency: Money.CURRENCY,
    };
  }

  async listEntries(
    walletId: Id,
    opts: { limit: number; offset: number },
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]> {
    return this.ledger.listByWallet(walletId, opts.limit, opts.offset, manager);
  }

  async listByReference(reference: string, manager?: EntityManager): Promise<LedgerEntryView[]> {
    return this.ledger.listByReference(reference, manager);
  }

  async getTopUpTotal(
    walletId: Id,
    fromUtc: Date,
    toUtc: Date,
    manager?: EntityManager,
  ): Promise<Money> {
    const total = await this.ledger.sumTopUpsInRange(walletId, fromUtc, toUtc, manager);
    return Money.from(total);
  }

  private async postMatrixEntry(
    type: Exclude<LedgerEntryType, LedgerEntryType.TOP_UP>,
    input: {
      walletId: Id;
      amount: Money;
      reference: string;
      idempotencyKey: string;
      actor: AuditActor;
      triggerSource?: string;
      reason?: string;
    },
    checkBucket: 'AVAILABLE' | 'HELD' | 'NONE',
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]> {
    this.assertPositiveAmount(input.amount);
    const legs = LEDGER_SIGN_MATRIX[type];
    const planned: NewLedgerEntry[] = legs.map((leg) => ({
      walletId: input.walletId,
      type,
      bucket: leg.bucket,
      amount: (leg.sign === -1 ? input.amount.negated() : input.amount).toString(),
      currency: Money.CURRENCY,
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
    }));

    return this.inTx(manager, async (m) => {
      const replayed = await this.assertIdempotent(
        input.idempotencyKey,
        input.walletId,
        planned,
        m,
      );
      if (replayed) {
        return replayed;
      }

      const before = await this.getBalances(input.walletId, m);
      if (checkBucket === 'AVAILABLE' && before.available.lt(input.amount)) {
        throw new InsufficientAvailableBalanceError();
      }
      if (checkBucket === 'HELD' && before.held.lt(input.amount)) {
        throw new InsufficientHeldBalanceError();
      }

      const inserted = await this.insert(planned, m);
      const after = await this.getBalances(input.walletId, m);

      await this.writeAudit(
        {
          reference: input.reference,
          type,
          walletId: input.walletId,
          amount: input.amount,
          actor: input.actor,
          triggerSource: input.triggerSource,
          reason: input.reason,
        },
        before,
        after,
        m,
      );

      return inserted;
    });
  }

  private assertPositiveAmount(amount: Money): void {
    if (!(amount instanceof Money) || !amount.gt(Money.zero())) {
      throw new InvalidLedgerAmountError();
    }
  }

  private async inTx<T>(
    manager: EntityManager | undefined,
    work: (m: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (manager) {
      return work(manager);
    }
    return this.tx.run(work);
  }

  private async assertIdempotent(
    key: string,
    walletId: Id,
    expected: NewLedgerEntry[],
    manager: EntityManager,
  ): Promise<LedgerEntryView[] | null> {
    const existing = await this.ledger.findByIdempotencyKey(key, walletId, manager);
    if (existing.length === 0) {
      return null;
    }

    if (existing.length !== expected.length) {
      const sameTypeAndRef = existing.every(
        (row) => row.type === expected[0]?.type && row.reference === expected[0]?.reference,
      );
      if (sameTypeAndRef) {
        throw new DuplicateLedgerPostingError();
      }
      throw new LedgerIdempotencyMismatchError();
    }

    const matches = expected.every((exp) =>
      existing.some(
        (row) =>
          row.type === exp.type &&
          row.bucket === exp.bucket &&
          row.amount === exp.amount &&
          row.reference === exp.reference,
      ),
    );
    if (!matches) {
      throw new LedgerIdempotencyMismatchError();
    }

    return existing;
  }

  private async insert(
    entries: NewLedgerEntry[],
    manager: EntityManager,
  ): Promise<LedgerEntryView[]> {
    return this.ledger.insertMany(entries, manager);
  }

  private async writeAudit(
    input: {
      reference: string;
      type: LedgerEntryType;
      walletId: Id;
      amount: Money;
      actor: AuditActor;
      triggerSource?: string;
      reason?: string;
    },
    before: BalanceSnapshot,
    after: BalanceSnapshot,
    manager: EntityManager,
  ): Promise<void> {
    await this.audit.write(
      {
        actor: input.actor,
        action: LEDGER_AUDIT_ACTION[input.type],
        targetTable: 'wallets',
        targetId: input.walletId,
        reference: input.reference,
        triggerSource: input.triggerSource ?? null,
        reason: input.reason ?? null,
        before: {
          walletId: input.walletId,
          reference: input.reference,
          type: input.type,
          amount: input.amount.toString(),
          available: before.available.toString(),
          held: before.held.toString(),
        },
        after: {
          walletId: input.walletId,
          reference: input.reference,
          type: input.type,
          amount: input.amount.toString(),
          available: after.available.toString(),
          held: after.held.toString(),
        },
      },
      manager,
    );
  }
}
