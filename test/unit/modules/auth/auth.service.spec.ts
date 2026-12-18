import { JwtService } from '@nestjs/jwt';
import { AuditAction, Role } from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { AccountsService } from '@app/modules/accounts/accounts.service';
import { AuditService, AuditWriterAdapter } from '@app/modules/audit/audit.service';
import { AuthService } from '@app/modules/auth/auth.service';
import { ScryptPasswordHasher } from '@app/modules/auth/password-hasher';
import { TokenService } from '@app/modules/auth/token.service';
import { LedgerService } from '@app/modules/ledger/ledger.service';
import { WalletsService } from '@app/modules/wallets/wallets.service';
import {
  expectDomainError,
  FakePaymentStatusPort,
  FakeTransactionRunner,
  FixedClock,
  InMemoryAccountsRepository,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
  InMemoryLedgerRepository,
  InMemoryWalletsRepository,
} from '../../../support/test-support';

describe('AuthService', () => {
  let clock: FixedClock;
  let accountsRepo: InMemoryAccountsRepository;
  let walletsRepo: InMemoryWalletsRepository;
  let ledgerRepo: InMemoryLedgerRepository;
  let auditRepo: InMemoryAuditRepository;
  let authRepo: InMemoryAuthRepository;
  let authService: AuthService;
  let tokenService: TokenService;

  beforeEach(() => {
    clock = new FixedClock();
    accountsRepo = new InMemoryAccountsRepository();
    walletsRepo = new InMemoryWalletsRepository();
    ledgerRepo = new InMemoryLedgerRepository(clock);
    auditRepo = new InMemoryAuditRepository(clock);
    authRepo = new InMemoryAuthRepository(clock);

    const tx = new FakeTransactionRunner(
      accountsRepo,
      walletsRepo,
      ledgerRepo,
      auditRepo,
      authRepo,
    );
    const audit = new AuditWriterAdapter(new AuditService(auditRepo, tx));
    const accounts = new AccountsService(accountsRepo, audit, tx);
    const ledger = new LedgerService(ledgerRepo, accounts, audit, tx, clock);
    const wallets = new WalletsService(walletsRepo, ledger, tx, new FakePaymentStatusPort());
    const hasher = new ScryptPasswordHasher({ N: 1024, r: 8, p: 1, keyLength: 32 });
    const jwt = new JwtService();
    tokenService = new TokenService(jwt, authRepo, accounts, clock, {
      accessSecret: 'test-access-secret',
      refreshSecret: 'test-refresh-secret',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 2592000,
      issuer: 'paylink',
      audience: 'paylink-api',
    });

    authService = new AuthService(
      accounts,
      wallets,
      authRepo,
      tokenService,
      hasher,
      audit,
      tx,
      clock,
    );
  });

  it('registers account, credential, wallet, and tokens atomically', async () => {
    const result = await authService.register({
      mobile: '01012345678',
      password: 'Password1',
      fullName: 'Sara Ahmed',
    });

    expect(result.account.mobile).toBe('01012345678');
    expect(result.tokens.accessToken).toBeTruthy();
    expect(walletsRepo.rows).toHaveLength(1);
    expect(authRepo.credentials).toHaveLength(1);
    expect(auditRepo.rows.filter((r) => r.action === AuditAction.accountRegistered)).toHaveLength(
      1,
    );
  });

  it('rejects duplicate mobile without creating a second account', async () => {
    await authService.register({
      mobile: '01012345678',
      password: 'Password1',
      fullName: 'Sara',
    });

    await expectDomainError(
      () =>
        authService.register({
          mobile: '01012345678',
          password: 'Password2',
          fullName: 'Sara 2',
        }),
      ErrorCode.DUPLICATE_MOBILE,
      409,
    );

    expect(accountsRepo.rows).toHaveLength(1);
  });

  it('logs in and audits auth.login_succeeded', async () => {
    await authService.register({
      mobile: '01012345678',
      password: 'Password1',
      fullName: 'Sara',
    });

    const loggedIn = await authService.login({ mobile: '01012345678', password: 'Password1' });
    expect(loggedIn.tokens.accessToken).toBeTruthy();
    expect(auditRepo.rows.some((r) => r.action === AuditAction.loginSucceeded)).toBe(true);
  });

  it('locks account for 15 minutes after 5 failed login attempts', async () => {
    await authService.register({
      mobile: '01012345678',
      password: 'Password1',
      fullName: 'Sara',
    });

    for (let i = 0; i < 5; i += 1) {
      await expectDomainError(
        () => authService.login({ mobile: '01012345678', password: 'WrongPassword1' }),
        ErrorCode.INVALID_CREDENTIALS,
        401,
      );
    }

    await expectDomainError(
      () => authService.login({ mobile: '01012345678', password: 'Password1' }),
      ErrorCode.ACCOUNT_LOCKED,
      403,
    );
  });

  it('rotates refresh tokens, revokes on logout, and bootstraps admin idempotently', async () => {
    const reg = await authService.register({
      mobile: '01012345678',
      password: 'Password1',
      fullName: 'Sara',
    });

    const refreshed = await authService.refresh(reg.tokens.refreshToken);
    expect(refreshed.tokens.refreshToken).not.toBe(reg.tokens.refreshToken);

    await authService.logout(
      { accountId: reg.account.id, role: Role.CUSTOMER, tokenId: 'j1', tokenVersion: 0 },
      refreshed.tokens.refreshToken,
    );
    await expectDomainError(
      () => tokenService.verifyAccessToken(refreshed.tokens.accessToken),
      ErrorCode.UNAUTHENTICATED,
      401,
    );

    const first = await authService.bootstrapAdmin({
      mobile: '01099999999',
      password: 'AdminPassword1',
      fullName: 'Platform Admin',
    });
    const second = await authService.bootstrapAdmin({
      mobile: '01099999999',
      password: 'AdminPassword1',
      fullName: 'Platform Admin',
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    await expectDomainError(
      () =>
        authService.bootstrapAdmin({
          mobile: '01012345678',
          password: 'AdminPassword1',
          fullName: 'Conflict User',
        }),
      ErrorCode.CONFLICT,
      409,
    );
  });
});