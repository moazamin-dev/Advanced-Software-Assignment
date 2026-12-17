import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@app/common/security/security';
import { AccountsService } from '@app/modules/accounts/accounts.service';
import { AuditService, AuditWriterAdapter } from '@app/modules/audit/audit.service';
import { DEFAULT_AUTH_SETTINGS, OTP_PURPOSE_REGISTRATION } from '@app/modules/auth/auth.constants';
import { JwtAuthGuard, RolesGuard } from '@app/modules/auth/auth.guards';
import { OtpService } from '@app/modules/auth/otp.service';
import { ScryptPasswordHasher } from '@app/modules/auth/password-hasher';
import { TokenService } from '@app/modules/auth/token.service';
import {
  anAccount,
  expectDomainError,
  FakeOtpDelivery,
  FakeTransactionRunner,
  FixedClock,
  InMemoryAccountsRepository,
  InMemoryAuditRepository,
  InMemoryAuthRepository,
} from '../../../support/test-support';

describe('Auth security, OTP, tokens, and guards', () => {
  let clock: FixedClock;
  let authRepo: InMemoryAuthRepository;
  let accountsRepo: InMemoryAccountsRepository;
  let accounts: AccountsService;
  let hasher: ScryptPasswordHasher;
  let tokenService: TokenService;

  beforeEach(() => {
    clock = new FixedClock();
    authRepo = new InMemoryAuthRepository(clock);
    accountsRepo = new InMemoryAccountsRepository();
    const auditRepo = new InMemoryAuditRepository(clock);
    const tx = new FakeTransactionRunner(accountsRepo, auditRepo, authRepo);
    accounts = new AccountsService(accountsRepo, new AuditWriterAdapter(new AuditService(auditRepo, tx)), tx);
    hasher = new ScryptPasswordHasher({ N: 1024, r: 8, p: 1, keyLength: 32 });
    tokenService = new TokenService(new JwtService(), authRepo, accounts, clock, {
      accessSecret: 'test-access-secret',
      refreshSecret: 'test-refresh-secret',
      accessTtlSeconds: 900,
      refreshTtlSeconds: 2592000,
      issuer: 'paylink',
      audience: 'paylink-api',
    });
  });

  it('hashes and verifies passwords with scrypt and detects rehash needs', async () => {
    const hash = await hasher.hash('Password1');

    expect(await hasher.verify('Password1', hash)).toBe(true);
    expect(await hasher.verify('WrongPass1', hash)).toBe(false);
    expect(hasher.needsRehash(hash)).toBe(false);
  });

  it('enforces OTP resend cooldown (60s) and max attempts (5)', async () => {
    const delivery = new FakeOtpDelivery();
    const otp = new OtpService(authRepo, hasher, delivery, clock, DEFAULT_AUTH_SETTINGS);

    await otp.requestRegistrationOtp('01012345678');
    await expectDomainError(
      () => otp.requestRegistrationOtp('01012345678'),
      ErrorCode.OTP_RESEND_TOO_SOON,
      429,
    );

    for (let i = 0; i < 5; i += 1) {
      await expectDomainError(
        () => otp.verifyAndConsume('01012345678', '000000', OTP_PURPOSE_REGISTRATION),
        ErrorCode.OTP_INVALID,
        400,
      );
    }

    await expectDomainError(
      () => otp.verifyAndConsume('01012345678', delivery.sent[0].code, OTP_PURPOSE_REGISTRATION),
      ErrorCode.OTP_ATTEMPTS_EXCEEDED,
      429,
    );
  });

  it('signs access tokens with sub, role, ver, and 900s expiry', async () => {
    const account = await accountsRepo.insert({
      mobile: '01012345678',
      fullName: 'Sara',
      role: Role.CUSTOMER,
      verificationLevel: anAccount().verificationLevel,
      status: anAccount().status,
    });
    await authRepo.insertCredential({
      accountId: account.id,
      passwordHash: 'h',
      hashAlgorithm: 'scrypt',
      passwordUpdatedAt: clock.now(),
    });

    const { tokens } = await tokenService.issueTokens(account, 0);
    const claims = await tokenService.verifyAccessToken(tokens.accessToken);

    expect(claims.sub).toBe(account.id);
    expect(claims.role).toBe(Role.CUSTOMER);
    expect(claims.ver).toBe(0);
    expect(tokens.expiresIn).toBe(900);
  });

  it('enforces Bearer token in JwtAuthGuard and allows @Public routes', async () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => key === IS_PUBLIC_KEY),
    } as unknown as Reflector;
    const guard = new JwtAuthGuard(tokenService, accounts, reflector);

    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ header: () => undefined }),
      }),
    } as unknown as ExecutionContext;

    expect(await guard.canActivate(ctx)).toBe(true);

    const privateReflector = {
      getAllAndOverride: jest.fn(() => false),
    } as unknown as Reflector;
    const privateGuard = new JwtAuthGuard(tokenService, accounts, privateReflector);

    await expectDomainError(
      () => privateGuard.canActivate(ctx),
      ErrorCode.UNAUTHENTICATED,
      401,
    );
  });

  it('rejects revoked token_version and enforces RolesGuard', async () => {
    const account = await accountsRepo.insert({
      mobile: '01012345678',
      fullName: 'Sara',
      role: Role.CUSTOMER,
      verificationLevel: anAccount().verificationLevel,
      status: anAccount().status,
    });
    await authRepo.insertCredential({
      accountId: account.id,
      passwordHash: 'h',
      hashAlgorithm: 'scrypt',
      passwordUpdatedAt: clock.now(),
    });
    const { tokens } = await tokenService.issueTokens(account, 0);
    await authRepo.bumpTokenVersion(account.id);

    await expectDomainError(
      () => tokenService.verifyAccessToken(tokens.accessToken),
      ErrorCode.UNAUTHENTICATED,
      401,
    );

    const rolesReflector = {
      getAllAndOverride: jest.fn((key: string) => (key === ROLES_KEY ? [Role.ADMIN] : undefined)),
    } as unknown as Reflector;
    const rolesGuard = new RolesGuard(rolesReflector, { record: jest.fn().mockResolvedValue(undefined) } as any);
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user: { accountId: '1', role: Role.CUSTOMER }, method: 'GET', originalUrl: '/admin/test' }),
      }),
    } as unknown as ExecutionContext;

    await expect(rolesGuard.canActivate(ctx)).rejects.toThrow(/Insufficient role/);
  });
});


