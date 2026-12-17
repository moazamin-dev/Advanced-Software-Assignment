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
});
