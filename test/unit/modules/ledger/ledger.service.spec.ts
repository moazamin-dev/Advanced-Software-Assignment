import { ActorType, AuditAction, LedgerBucket, LedgerEntryType } from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { Money } from '@app/common/money/money';
import { AccountsService } from '@app/modules/accounts/accounts.service';
import { AuditService, AuditWriterAdapter } from '@app/modules/audit/audit.service';
import { LedgerService } from '@app/modules/ledger/ledger.service';
import {
  expectDomainError,
  FakeTransactionRunner,
  FixedClock,
  InMemoryAccountsRepository,
  InMemoryAuditRepository,
  InMemoryLedgerRepository,
} from '../../../support/test-support';

describe('LedgerService', () => {
  let clock: FixedClock;
  let ledgerRepo: InMemoryLedgerRepository;
  let auditRepo: InMemoryAuditRepository;
  let tx: FakeTransactionRunner;
  let ledger: LedgerService;
  const actor = { id: '1', type: ActorType.CUSTOMER };

  beforeEach(() => {
    clock = new FixedClock();
    ledgerRepo = new InMemoryLedgerRepository(clock);
    auditRepo = new InMemoryAuditRepository(clock);
    const accountsRepo = new InMemoryAccountsRepository();
    tx = new FakeTransactionRunner(ledgerRepo, auditRepo, accountsRepo);
    const audit = new AuditWriterAdapter(new AuditService(auditRepo, tx));
    const accounts = new AccountsService(accountsRepo, audit, tx);
    ledger = new LedgerService(ledgerRepo, accounts, audit, tx, clock);
  });

  it('posts HOLD moving AVAILABLE to HELD and records money audit with balances', async () => {
    await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('1000.00'),
      reference: 'topup:1',
      idempotencyKey: 'k-topup',
      actor,
    });

    const entries = await ledger.hold({
      walletId: '1',
      amount: Money.from('102.50'),
      reference: 'payment:1',
      idempotencyKey: 'k-hold',
      actor,
      triggerSource: 'PAYMENT',
    });

    expect(entries).toHaveLength(2);
    const balances = await ledger.getBalances('1');
    expect(balances.available.toString()).toBe('897.50');
    expect(balances.held.toString()).toBe('102.50');
    expect(auditRepo.rows[1].action).toBe(AuditAction.ledgerHold);
    expect((auditRepo.rows[1].after as { available: string; held: string }).available).toBe(
      '897.50',
    );
  });

  it('rejects HOLD beyond available balance with 409 and zero writes', async () => {
    await expectDomainError(
      () =>
        ledger.hold({
          walletId: '1',
          amount: Money.from('10.00'),
          reference: 'payment:2',
          idempotencyKey: 'k-hold-fail',
          actor,
        }),
      ErrorCode.INSUFFICIENT_AVAILABLE_BALANCE,
      409,
    );

    expect(ledgerRepo.rows).toHaveLength(0);
    expect(auditRepo.rows).toHaveLength(0);
  });

  it('posts RELEASE and rejects releasing more than held', async () => {
    await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('200.00'),
      reference: 'topup:2',
      idempotencyKey: 'k-t2',
      actor,
    });
    await ledger.hold({
      walletId: '1',
      amount: Money.from('50.00'),
      reference: 'payment:3',
      idempotencyKey: 'k-h3',
      actor,
    });

    await ledger.release({
      walletId: '1',
      amount: Money.from('50.00'),
      reference: 'payment:3',
      idempotencyKey: 'k-r3',
      actor,
    });

    const balances = await ledger.getBalances('1');
    expect(balances.available.toString()).toBe('200.00');
    expect(balances.held.toString()).toBe('0.00');

    await expectDomainError(
      () =>
        ledger.release({
          walletId: '1',
          amount: Money.from('1.00'),
          reference: 'payment:3',
          idempotencyKey: 'k-r3-fail',
          actor,
        }),
      ErrorCode.INSUFFICIENT_HELD_BALANCE,
      409,
    );
  });

  it('posts CAPTURE (HELD-) and COMMISSION (AVAILABLE+) matching the sign matrix', async () => {
    await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('500.00'),
      reference: 'topup:4',
      idempotencyKey: 'k-t4',
      actor,
    });
    await ledger.hold({
      walletId: '1',
      amount: Money.from('102.50'),
      reference: 'payment:4',
      idempotencyKey: 'k-h4',
      actor,
    });

    const cap = await ledger.capture({
      walletId: '1',
      amount: Money.from('102.50'),
      reference: 'payment:4',
      idempotencyKey: 'k-c4',
      actor,
    });
    const comm = await ledger.creditCommission({
      walletId: '2',
      amount: Money.from('1.00'),
      reference: 'payment:4',
      idempotencyKey: 'k-comm4',
      actor: { id: '2', type: ActorType.AGENT },
    });

    expect(cap[0].bucket).toBe(LedgerBucket.HELD);
    expect(cap[0].amount).toBe('-102.50');
    expect(comm[0].type).toBe(LedgerEntryType.COMMISSION);
    expect(comm[0].amount).toBe('1.00');
  });

  it('supports TOP_UP credit/debit and rejects non-positive amounts', async () => {
    const credit = await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('300.00'),
      reference: 'topup:5',
      idempotencyKey: 'k-t5',
      direction: 'CREDIT',
      actor,
    });
    const debit = await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('100.00'),
      reference: 'topup:6',
      idempotencyKey: 'k-t6',
      direction: 'DEBIT',
      actor,
    });

    expect(credit[0].amount).toBe('300.00');
    expect(debit[0].amount).toBe('-100.00');

    await expectDomainError(
      () =>
        ledger.postTopUp({
          walletId: '1',
          amount: Money.zero(),
          reference: 'topup:7',
          idempotencyKey: 'k-t7',
          actor,
        }),
      ErrorCode.INVALID_LEDGER_AMOUNT,
      400,
    );
  });

  it('replays scoped idempotent postings without a second audit and rejects mismatches', async () => {
    const first = await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('50.00'),
      reference: 'topup:8',
      idempotencyKey: 'k-idem',
      actor,
    });
    const second = await ledger.postTopUp({
      walletId: '1',
      amount: Money.from('50.00'),
      reference: 'topup:8',
      idempotencyKey: 'k-idem',
      actor,
    });

    expect(second).toHaveLength(1);
    expect(second[0].id).toBe(first[0].id);
    expect(auditRepo.rows).toHaveLength(1);

    await expectDomainError(
      () =>
        ledger.postTopUp({
          walletId: '1',
          amount: Money.from('75.00'),
          reference: 'topup:8',
          idempotencyKey: 'k-idem',
          actor,
        }),
      ErrorCode.LEDGER_IDEMPOTENCY_MISMATCH,
      409,
    );
  });

  it('rolls back all ledger entries if audit write fails', async () => {
    auditRepo.failNextInsert = true;

    await expect(
      ledger.postTopUp({
        walletId: '1',
        amount: Money.from('100.00'),
        reference: 'topup:9',
        idempotencyKey: 'k-t9',
        actor,
      }),
    ).rejects.toThrow(/Simulated audit failure/);

    expect(ledgerRepo.rows).toHaveLength(0);
    expect((await ledger.getBalances('1')).available.toString()).toBe('0.00');
  });
});
