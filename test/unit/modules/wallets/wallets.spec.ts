import { ActorType, Role } from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { Money } from '@app/common/money/money';
import { AccountsService } from '@app/modules/accounts/accounts.service';
import { AuditService, AuditWriterAdapter } from '@app/modules/audit/audit.service';
import { LedgerService } from '@app/modules/ledger/ledger.service';
import { TopUpLimitService } from '@app/modules/wallets/topup-limit.service';
import { CardPanValidator, TopUpsService } from '@app/modules/wallets/topups.service';
import { WalletsService } from '@app/modules/wallets/wallets.service';
import {
  anAuthActor,
  expectDomainError,
  FakeLimitsConfigPort,
  FakePaymentStatusPort,
  FakeTransactionRunner,
  FixedClock,
  InMemoryAccountsRepository,
  InMemoryAuditRepository,
  InMemoryLedgerRepository,
  InMemoryWalletsRepository,
} from '../../../support/test-support';

describe('Wallets & TopUps', () => {
  let clock: FixedClock;
  let accountsRepo: InMemoryAccountsRepository;
  let walletsRepo: InMemoryWalletsRepository;
  let ledgerRepo: InMemoryLedgerRepository;
  let auditRepo: InMemoryAuditRepository;
  let paymentStatus: FakePaymentStatusPort;
  let accounts: AccountsService;
  let ledger: LedgerService;
  let wallets: WalletsService;
  let topUps: TopUpsService;

  beforeEach(() => {
    clock = new FixedClock('2026-12-13T10:00:00.000Z');
    accountsRepo = new InMemoryAccountsRepository();
    walletsRepo = new InMemoryWalletsRepository();
    ledgerRepo = new InMemoryLedgerRepository(clock);
    auditRepo = new InMemoryAuditRepository(clock);
    paymentStatus = new FakePaymentStatusPort();

    const tx = new FakeTransactionRunner(accountsRepo, walletsRepo, ledgerRepo, auditRepo);
    const audit = new AuditWriterAdapter(new AuditService(auditRepo, tx));
    accounts = new AccountsService(accountsRepo, audit, tx);
    ledger = new LedgerService(ledgerRepo, accounts, audit, tx, clock);
    wallets = new WalletsService(walletsRepo, ledger, tx, paymentStatus);
    const cap = new TopUpLimitService(ledger, new FakeLimitsConfigPort(), clock);
    const pan = new CardPanValidator({ testPans: ['4111111111111111', '5500000000000004'] });
    topUps = new TopUpsService(wallets, accounts, accounts, ledger, cap, pan, tx, clock);
  });

  it('derives balances from ledger and returns 0.00 for an empty wallet', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    await wallets.ensureWallet(acc.id);
    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });

    const empty = await wallets.getBalances(actor);
    expect(empty.available).toBe('0.00');
    expect(empty.held).toBe('0.00');
    expect(empty.currency).toBe('EGP');
  });

  it('returns newest-first history with paymentStatus: null', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const w = await wallets.ensureWallet(acc.id);
    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });

    await ledger.postTopUp({
      walletId: w.id,
      amount: Money.from('100.00'),
      reference: 'topup:first',
      idempotencyKey: 'k1',
      actor: { id: acc.id, type: ActorType.CUSTOMER },
    });
    clock.advanceSeconds(10);
    await ledger.postTopUp({
      walletId: w.id,
      amount: Money.from('200.00'),
      reference: 'topup:second',
      idempotencyKey: 'k2',
      actor: { id: acc.id, type: ActorType.CUSTOMER },
    });

    const history = await wallets.getHistory(actor, { page: 1, limit: 20 });
    expect(history.data).toHaveLength(2);
    expect(history.data[0].reference).toBe('topup:second');
    expect(history.data[0].paymentStatus).toBeNull();
    expect(history.data[0].direction).toBe('CREDIT');
  });

  it('shows the real payment status for payment-backed ledger entries', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const w = await wallets.ensureWallet(acc.id);
    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });
    const reference = 'cc042418-4b95-4f89-82aa-34ac96fff29b';

    await ledger.postTopUp({
      walletId: w.id,
      amount: Money.from('100.00'),
      reference: 'topup:seed',
      idempotencyKey: 'seed',
      actor: { id: acc.id, type: ActorType.CUSTOMER },
    });
    await ledger.hold({
      walletId: w.id,
      amount: Money.from('51.00'),
      reference,
      idempotencyKey: 'hold-1',
      actor: { id: acc.id, type: ActorType.CUSTOMER },
    });
    paymentStatus.withStatus(reference, 'UNKNOWN');

    const history = await wallets.getHistory(actor, { page: 1, limit: 20 });
    expect(history.data[0].reference).toBe(reference);
    expect(history.data[0].paymentStatus).toBe('UNKNOWN');
  });

  it('paginates wallet history with hasNext and no total count', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const w = await wallets.ensureWallet(acc.id);
    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });

    for (let i = 1; i <= 3; i += 1) {
      clock.advanceSeconds(1);
      await ledger.postTopUp({
        walletId: w.id,
        amount: Money.from('10.00'),
        reference: `topup:${i}`,
        idempotencyKey: `k-${i}`,
        actor: { id: acc.id, type: ActorType.CUSTOMER },
      });
    }

    const page1 = await wallets.getHistory(actor, { page: 1, limit: 2 });
    const page2 = await wallets.getHistory(actor, { page: 2, limit: 2 });

    expect(page1.data).toHaveLength(2);
    expect(page1.hasNext).toBe(true);
    expect(page2.data).toHaveLength(1);
    expect(page2.hasNext).toBe(false);
  });

  it('scopes /wallets/me structurally to the authenticated actor', async () => {
    const a1 = await accounts.createAccount({ mobile: '01012345678', fullName: 'User A' });
    const a2 = await accounts.createAccount({ mobile: '01098765432', fullName: 'User B' });
    const w1 = await wallets.ensureWallet(a1.id);
    const w2 = await wallets.ensureWallet(a2.id);

    const b1 = await wallets.getBalances(anAuthActor({ accountId: a1.id }));
    const b2 = await wallets.getBalances(anAuthActor({ accountId: a2.id }));

    expect(b1.walletId).toBe(w1.id);
    expect(b2.walletId).toBe(w2.id);
    expect(b1.walletId).not.toBe(b2.walletId);
  });

  it('allows blocked accounts to read balances and history while blocking money movement', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    await wallets.ensureWallet(acc.id);
    await accounts.block(anAuthActor({ accountId: '99', role: Role.SUPPORT }), acc.id, 'Fraud check');

    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });
    const balance = await wallets.getBalances(actor);
    expect(balance.available).toBe('0.00');

    await expectDomainError(
      () =>
        topUps.cardTopUp(actor, {
          amount: Money.from('50.00'),
          pan: '4111111111111111',
          idempotencyKey: 'idem-blocked-1',
        }),
      ErrorCode.ACCOUNT_BLOCKED,
      403,
    );
  });

  it('processes valid card top-up with last4 only and rejects invalid PAN with zero writes', async () => {
    const acc = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    await wallets.ensureWallet(acc.id);
    const actor = anAuthActor({ accountId: acc.id, role: Role.CUSTOMER });

    await expectDomainError(
      () =>
        topUps.cardTopUp(actor, {
          amount: Money.from('500.00'),
          pan: '9999999999999999',
          idempotencyKey: 'idem-bad-pan',
        }),
      ErrorCode.INVALID_CARD,
      400,
    );
    expect(ledgerRepo.rows).toHaveLength(0);

    const result = await topUps.cardTopUp(actor, {
      amount: Money.from('500.00'),
      pan: '4111111111111111',
      idempotencyKey: 'idem-good-pan',
    });

    expect(result.cardLast4).toBe('1111');
    expect(result.availableBalance).toBe('500.00');
    expect(auditRepo.rows.some((r) => r.triggerSource === 'CARD')).toBe(true);
  });

  it('enforces daily top-up caps and handles agent-cash transfers atomically', async () => {
    const customer = await accounts.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const agent = await accounts.createAccount({
      mobile: '01112345678',
      fullName: 'Agent',
      role: Role.AGENT,
    });
    const cw = await wallets.ensureWallet(customer.id);
    const aw = await wallets.ensureWallet(agent.id);

    await ledger.postTopUp({
      walletId: cw.id,
      amount: Money.from('29800.00'),
      reference: 'topup:seed-c',
      idempotencyKey: 'seed-c',
      actor: { id: customer.id, type: ActorType.CUSTOMER },
    });

    await expectDomainError(
      () =>
        topUps.cardTopUp(anAuthActor({ accountId: customer.id }), {
          amount: Money.from('500.00'),
          pan: '4111111111111111',
          idempotencyKey: 'idem-cap-exceeded',
        }),
      ErrorCode.DAILY_TOPUP_LIMIT_EXCEEDED,
      409,
    );

    const agentActor = anAuthActor({ accountId: agent.id, role: Role.AGENT });
    await expectDomainError(
      () =>
        topUps.agentCashTopUp(agentActor, {
          customerMobile: customer.mobile,
          amount: Money.from('100.00'),
          idempotencyKey: 'idem-agent-low',
        }),
      ErrorCode.INSUFFICIENT_AGENT_FUNDS,
      409,
    );

    await ledger.postTopUp({
      walletId: aw.id,
      amount: Money.from('500.00'),
      reference: 'topup:seed-a',
      idempotencyKey: 'seed-a',
      actor: { id: agent.id, type: ActorType.AGENT },
    });

    const cashResult = await topUps.agentCashTopUp(agentActor, {
      customerMobile: customer.mobile,
      amount: Money.from('150.00'),
      idempotencyKey: 'idem-agent-ok',
    });

    expect(cashResult.customerAvailableBalance).toBe('29950.00');
    expect(cashResult.agentAvailableBalance).toBe('350.00');
    expect(cashResult.reference).toMatch(/^topup:[0-9a-f]{32}$/);
  });
});
