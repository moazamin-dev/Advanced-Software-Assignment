import { Injectable } from '@nestjs/common';
import { Money } from '../../common/money/money';
import { LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { WalletGate } from '../payments/orchestration/payment-orchestration';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { WalletEntity } from '../wallets/entities/wallet.entity';
import { LedgerRepository } from './ledger.repository';

function negative(amount: Money): Money {
  return Money.zero().subtract(amount);
}

/** Implements wallet holds/captures/releases exclusively through append-only ledger entries. */
@Injectable()
export class LedgerWalletGate implements WalletGate {
  constructor(
    private readonly unitOfWork: PaymentUnitOfWork,
    private readonly ledger: LedgerRepository,
  ) {}

  async hold(input: {
    walletId: string;
    paymentRef: string;
    amount: Money;
    cairoBusinessDate: string;
    actorId: string;
  }): Promise<{ ok: boolean; reason?: string }> {
    const wallet = await this.unitOfWork.manager
      .createQueryBuilder(WalletEntity, 'wallet')
      .select('wallet.id')
      .where('wallet.id = :walletId', { walletId: input.walletId })
      .setLock('pessimistic_write')
      .getOne();
    if (!wallet) return { ok: false, reason: 'wallet not found' };

    const available = await this.ledger.sumByBucket(input.walletId, LedgerBucket.AVAILABLE);
    if (available.cmp(input.amount) < 0) return { ok: false, reason: 'insufficient funds' };

    const paymentId = await this.paymentIdForRef(input.paymentRef);
    await this.ledger.append([
      {
        walletId: input.walletId,
        paymentId,
        entryType: LedgerEntryType.HOLD,
        bucket: LedgerBucket.AVAILABLE,
        amount: negative(input.amount),
        referenceCode: input.paymentRef,
      },
      {
        walletId: input.walletId,
        paymentId,
        entryType: LedgerEntryType.HOLD,
        bucket: LedgerBucket.HELD,
        amount: input.amount,
        referenceCode: input.paymentRef,
      },
    ]);
    return { ok: true };
  }

  async capture(input: { paymentRef: string; amount: Money; actorId: string }): Promise<void> {
    const walletId = await this.walletIdForPayment(input.paymentRef);
    await this.ledger.append([
      {
        walletId,
        paymentId: await this.paymentIdForRef(input.paymentRef),
        entryType: LedgerEntryType.CAPTURE,
        bucket: LedgerBucket.HELD,
        amount: negative(input.amount),
        referenceCode: input.paymentRef,
      },
    ]);
  }

  async release(input: { paymentRef: string; amount: Money; actorId: string }): Promise<void> {
    const walletId = await this.walletIdForPayment(input.paymentRef);
    const paymentId = await this.paymentIdForRef(input.paymentRef);
    await this.ledger.append([
      {
        walletId,
        paymentId,
        entryType: LedgerEntryType.RELEASE,
        bucket: LedgerBucket.HELD,
        amount: negative(input.amount),
        referenceCode: input.paymentRef,
      },
      {
        walletId,
        paymentId,
        entryType: LedgerEntryType.RELEASE,
        bucket: LedgerBucket.AVAILABLE,
        amount: input.amount,
        referenceCode: input.paymentRef,
      },
    ]);
  }

  async creditCommission(input: {
    paymentRef: string;
    amount: Money;
    agentId: string;
    actorId: string;
  }): Promise<void> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT id::text AS id FROM wallets WHERE account_id = $1`,
      [input.agentId],
    );
    let walletId = rows?.[0]?.id ? String(rows[0].id) : null;
    if (!walletId) {
      const inserted = await this.unitOfWork.manager.query(
        `INSERT INTO wallets (account_id) VALUES ($1)
         ON CONFLICT (account_id) DO NOTHING
         RETURNING id::text AS id`,
        [input.agentId],
      );
      walletId = inserted?.[0]?.id ? String(inserted[0].id) : null;
    }
    if (!walletId) throw new Error(`Unable to resolve commission wallet for agent ${input.agentId}`);

    await this.ledger.append([
      {
        walletId,
        paymentId: await this.paymentIdForRef(input.paymentRef),
        entryType: LedgerEntryType.COMMISSION,
        bucket: LedgerBucket.AVAILABLE,
        amount: input.amount,
        referenceCode: input.paymentRef,
      },
    ]);
  }

  private async walletIdForPayment(paymentRef: string): Promise<string> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT payer_wallet_id::text AS id FROM payments WHERE payment_ref = $1`,
      [paymentRef],
    );
    if (!rows?.[0]?.id) throw new Error(`Payment not found: ${paymentRef}`);
    return String(rows[0].id);
  }

  private async paymentIdForRef(paymentRef: string): Promise<string> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT id::text AS id FROM payments WHERE payment_ref = $1`,
      [paymentRef],
    );
    if (!rows?.[0]?.id) throw new Error(`Payment not found: ${paymentRef}`);
    return String(rows[0].id);
  }
}
