import {
  AccountStatus,
  AuditAction,
  Role,
  VerificationLevel,
} from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { AccountsService } from '@app/modules/accounts/accounts.service';
import { AuditService, AuditWriterAdapter } from '@app/modules/audit/audit.service';
import {
  anAuthActor,
  expectDomainError,
  FakeTransactionRunner,
  InMemoryAccountsRepository,
  InMemoryAuditRepository,
} from '../../../support/test-support';

describe('AccountsService', () => {
  let accountsRepo: InMemoryAccountsRepository;
  let auditRepo: InMemoryAuditRepository;
  let tx: FakeTransactionRunner;
  let service: AccountsService;

  beforeEach(() => {
    accountsRepo = new InMemoryAccountsRepository();
    auditRepo = new InMemoryAuditRepository();
    tx = new FakeTransactionRunner(accountsRepo, auditRepo);
    const audit = new AuditWriterAdapter(new AuditService(auditRepo, tx));
    service = new AccountsService(accountsRepo, audit, tx);
  });

  it('creates a BASIC ACTIVE account and writes account.registered audit atomically', async () => {
    const account = await service.createAccount({
      mobile: '+20 101 234 5678',
      fullName: 'Sara Ahmed',
    });

    expect(account.mobile).toBe('01012345678');
    expect(account.verificationLevel).toBe(VerificationLevel.BASIC);
    expect(account.status).toBe(AccountStatus.ACTIVE);
    expect(auditRepo.rows).toHaveLength(1);
    expect(auditRepo.rows[0].action).toBe(AuditAction.accountRegistered);
  });

  it('rejects duplicate mobile numbers with 409 and writes nothing', async () => {
    await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });

    await expectDomainError(
      () => service.createAccount({ mobile: '01012345678', fullName: 'Duplicate' }),
      ErrorCode.DUPLICATE_MOBILE,
      409,
    );

    expect(accountsRepo.rows).toHaveLength(1);
    expect(auditRepo.rows).toHaveLength(1);
  });

  it('upgrades BASIC account to VERIFIED and audits before/after', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const admin = anAuthActor({ accountId: '99', role: Role.ADMIN });

    const upgraded = await service.upgradeToVerified(admin, created.id, 'National ID verified');

    expect(upgraded.verificationLevel).toBe(VerificationLevel.VERIFIED);
    expect(auditRepo.rows).toHaveLength(2);
    expect(auditRepo.rows[1].action).toBe(AuditAction.accountVerified);
    expect((auditRepo.rows[1].before as { verificationLevel: string }).verificationLevel).toBe(
      VerificationLevel.BASIC,
    );
    expect((auditRepo.rows[1].after as { verificationLevel: string }).verificationLevel).toBe(
      VerificationLevel.VERIFIED,
    );
  });

  it('returns 200 no-op without writes or audit when already VERIFIED', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const admin = anAuthActor({ accountId: '99', role: Role.ADMIN });
    await service.upgradeToVerified(admin, created.id, 'Initial approval');

    const result = await service.upgradeToVerified(admin, created.id, 'Repeated approval');

    expect(result.verificationLevel).toBe(VerificationLevel.VERIFIED);
    expect(auditRepo.rows).toHaveLength(2);
  });

  it('rejects upgrade on non-ACTIVE account with 409', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const support = anAuthActor({ accountId: '50', role: Role.SUPPORT });
    await service.block(support, created.id, 'Suspicious activity');

    const admin = anAuthActor({ accountId: '99', role: Role.ADMIN });
    await expectDomainError(
      () => service.upgradeToVerified(admin, created.id, 'Cannot upgrade blocked'),
      ErrorCode.INVALID_VERIFICATION_TRANSITION,
      409,
    );
  });

  it('creates one pending verification request and is idempotent while pending', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const customer = anAuthActor({ accountId: created.id, role: Role.CUSTOMER });
    const { svc } = withVerificationRepo(accountsRepo, auditRepo);

    const first = await svc.requestVerification(customer, 'National ID ready');
    const second = await svc.requestVerification(customer, 'duplicate');

    expect(first.status).toBe('PENDING');
    expect(second.id).toBe(first.id);
    expect(auditRepo.rows.filter((r) => r.action === AuditAction.accountVerificationRequested)).toHaveLength(1);
  });

  it('approves a pending request and upgrades the account in the same decision', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const customer = anAuthActor({ accountId: created.id, role: Role.CUSTOMER });
    const admin = anAuthActor({ accountId: '99', role: Role.ADMIN });
    const { svc } = withVerificationRepo(accountsRepo, auditRepo);
    const request = await svc.requestVerification(customer);

    const decided = await svc.decideVerificationRequest(admin, String(request.id), 'APPROVE', 'KYC reviewed');

    expect(decided.status).toBe('APPROVED');
    expect((await accountsRepo.findById(created.id))?.verificationLevel).toBe(VerificationLevel.VERIFIED);
    expect(auditRepo.rows.map((r) => r.action)).toEqual(expect.arrayContaining([
      AuditAction.accountVerificationRequested,
      AuditAction.accountVerified,
      AuditAction.accountVerificationApproved,
    ]));
  });

  it('declines a pending request without changing the verification level', async () => {
    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    const customer = anAuthActor({ accountId: created.id, role: Role.CUSTOMER });
    const admin = anAuthActor({ accountId: '99', role: Role.ADMIN });
    const { svc } = withVerificationRepo(accountsRepo, auditRepo);
    const request = await svc.requestVerification(customer);

    const decided = await svc.decideVerificationRequest(admin, String(request.id), 'DECLINE', 'Documents missing');

    expect(decided.status).toBe('DECLINED');
    expect((await accountsRepo.findById(created.id))?.verificationLevel).toBe(VerificationLevel.BASIC);
    expect(auditRepo.rows.map((r) => r.action)).toContain(AuditAction.accountVerificationDeclined);
  });

  it('handles lookup and status ports accurately', async () => {
    await expectDomainError(
      () => service.assertCanMoveMoney('999'),
      ErrorCode.ACCOUNT_NOT_FOUND,
      404,
    );

    const created = await service.createAccount({ mobile: '01012345678', fullName: 'Sara' });
    expect((await service.findById(created.id))?.id).toBe(created.id);
    expect((await service.assertCanMoveMoney(created.id)).status).toBe(AccountStatus.ACTIVE);
  });

  function withVerificationRepo(
    accounts: InMemoryAccountsRepository,
    audits: InMemoryAuditRepository,
  ) {
    let seq = 1;
    const rows: Array<Record<string, unknown>> = [];
    const repo = {
      rows,
      findOne: async (opts: { where?: Record<string, unknown>; order?: Record<string, 'ASC' | 'DESC'> }) => {
        const where = opts.where ?? {};
        let found = rows.filter((r) => Object.keys(where).every((k) => String(r[k]) === String(where[k])));
        if (opts.order) {
          const key = Object.keys(opts.order)[0];
          const dir = opts.order[key] === 'DESC' ? -1 : 1;
          found = found.slice().sort((a, b) => (new Date(a[key] as string).getTime() - new Date(b[key] as string).getTime()) * dir);
        }
        return found[0] ?? null;
      },
      find: async (opts: { where?: Record<string, unknown> }) => {
        const where = opts.where ?? {};
        return rows.filter((r) => Object.keys(where).every((k) => String(r[k]) === String(where[k])));
      },
      create: (data: Record<string, unknown>) => ({ ...data }),
      save: async (entity: Record<string, unknown>) => {
        if (!entity.id) {
          entity.id = String(seq++);
          rows.push(entity);
        }
        return entity;
      },
    };
    const manager = { getRepository: () => repo };
    const tx = { run: async (work: (m: unknown) => Promise<unknown>) => work(manager) };
    const audit = new AuditWriterAdapter(new AuditService(audits, tx as never));
    return {
      svc: new AccountsService(accounts, audit, tx as never, repo as never),
      repo,
    };
  }
});
