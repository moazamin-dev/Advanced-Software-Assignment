import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@app/common/contracts/enums';
import { ErrorCode } from '@app/common/errors/errors';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@app/common/security/security';
import { JwtAuthGuard, RolesGuard } from '@app/modules/auth/auth.guards';
import { TokenService } from '@app/modules/auth/token.service';
import { AdminCatalogController } from '@app/modules/catalog/admin-catalog.controller';
import {
  anAccount,
  expectDomainError,
  FixedClock,
  InMemoryAuthRepository,
} from '../../../support/test-support';

const jwtConfig = {
  accessSecret: 'test-access-secret',
  refreshSecret: 'test-refresh-secret',
  accessTtlSeconds: 900,
  refreshTtlSeconds: 2592000,
  issuer: 'paylink',
  audience: 'paylink-api',
};

async function setup(role: Role = Role.ADMIN) {
  const clock = new FixedClock();
  const authRepo = new InMemoryAuthRepository(clock);
  const account = anAccount({ id: '4', mobile: '01141171574', role });
  const accounts = {
    findById: jest.fn(async (id: string) => (id === account.id ? account : null)),
  };
  await authRepo.insertCredential({
    accountId: account.id,
    passwordHash: 'h',
    hashAlgorithm: 'scrypt',
    passwordUpdatedAt: clock.now(),
  });
  const tokens = new TokenService(new JwtService(), authRepo, accounts as any, clock, jwtConfig);
  const issued = await tokens.issueTokens(account, 0);
  return { account, tokens, accessToken: issued.tokens.accessToken, authRepo };
}

function requestContext(authorization?: string) {
  const request: any = {
    user: undefined,
    method: 'GET',
    originalUrl: '/admin/promotions',
    header: (name: string) =>
      name.toLowerCase() === 'authorization' ? authorization : undefined,
  };
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { ctx, request };
}

function adminRouteReflector(): Reflector {
  return {
    getAllAndOverride: jest.fn((key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === ROLES_KEY) return [Role.ADMIN];
      return undefined;
    }),
  } as unknown as Reflector;
}

describe('Admin access to GET /admin/promotions', () => {
  it('lets an ADMIN bearer token through JwtAuthGuard and RolesGuard', async () => {
    const { tokens, accessToken } = await setup(Role.ADMIN);
    const reflector = adminRouteReflector();
    const { ctx, request } = requestContext(`Bearer ${accessToken}`);

    await expect(new JwtAuthGuard(tokens, { findById: async () => anAccount({ id: '4', role: Role.ADMIN }) } as any, reflector).canActivate(ctx)).resolves.toBe(true);
    expect(request.user).toMatchObject({ accountId: '4', role: Role.ADMIN, tokenVersion: 0 });

    const rolesGuard = new RolesGuard(reflector, { record: jest.fn().mockResolvedValue(undefined) } as any);
    await expect(rolesGuard.canActivate(ctx)).resolves.toBe(true);
  });

  it('tolerates a duplicated Bearer prefix pasted into Swagger Authorize', async () => {
    const { tokens, accessToken } = await setup(Role.ADMIN);
    const reflector = adminRouteReflector();
    const { ctx, request } = requestContext(`Bearer Bearer ${accessToken}`);

    await expect(
      new JwtAuthGuard(tokens, { findById: async () => anAccount({ id: '4', role: Role.ADMIN }) } as any, reflector).canActivate(ctx),
    ).resolves.toBe(true);
    expect(request.user).toMatchObject({ accountId: '4', role: Role.ADMIN });
  });

  it('rejects a CUSTOMER token on the ADMIN role guard', async () => {
    const { tokens, accessToken } = await setup(Role.CUSTOMER);
    const reflector = adminRouteReflector();
    const { ctx } = requestContext(`Bearer ${accessToken}`);

    await expect(
      new JwtAuthGuard(tokens, { findById: async () => anAccount({ id: '4', role: Role.CUSTOMER }) } as any, reflector).canActivate(ctx),
    ).resolves.toBe(true);
    const rolesGuard = new RolesGuard(reflector, { record: jest.fn().mockResolvedValue(undefined) } as any);
    await expect(rolesGuard.canActivate(ctx)).rejects.toThrow(/Insufficient role/);
  });

  it('rejects tokens signed with another secret or revoked by token_version', async () => {
    const { tokens, account, authRepo } = await setup(Role.ADMIN);
    const clock = new FixedClock();
    const foreign = new TokenService(new JwtService(), authRepo, { findById: async () => account } as any, clock, {
      ...jwtConfig,
      accessSecret: 'a-different-secret',
    });
    const foreignToken = await foreign.signAccessToken(account, 0);

    await expectDomainError(() => tokens.verifyAccessToken(foreignToken), ErrorCode.UNAUTHENTICATED, 401);

    const fresh = await tokens.issueTokens(account, 0);
    await authRepo.bumpTokenVersion(account.id);
    await expectDomainError(() => tokens.verifyAccessToken(fresh.tokens.accessToken), ErrorCode.UNAUTHENTICATED, 401);
  });

  it('delegates GET /admin/promotions to the catalog service', async () => {
    const promotions = [{ id: '1', name: 'Ramadan' }];
    const catalog = { listPromotions: jest.fn().mockResolvedValue(promotions) };
    const controller = new AdminCatalogController(catalog as any);

    await expect(controller.listPromotions()).resolves.toEqual(promotions);
    expect(catalog.listPromotions).toHaveBeenCalledTimes(1);
  });
});
