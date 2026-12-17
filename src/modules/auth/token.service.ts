import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { EntityManager } from 'typeorm';
import { Role } from '../../common/contracts/enums';
import type { AccountQueryPort, ClockPort } from '../../common/contracts/ports';
import type { AuthRepository } from '../../common/contracts/repositories';
import {
  ACCOUNT_QUERY_PORT,
  AUTH_REPOSITORY,
  CLOCK_PORT,
} from '../../common/contracts/tokens';
import type { AccountView, Id } from '../../common/contracts/views';
import {
  RefreshTokenInvalidError,
  RefreshTokenReuseError,
  UnauthenticatedError,
} from '../../common/errors/errors';
import { AppConfig } from '../../config/configuration';

export interface AccessClaims {
  sub: Id;
  role: Role;
  jti: string;
  ver: number;
  iss: string;
  aud: string;
}

export type JwtConfig = AppConfig['jwt'];

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(AUTH_REPOSITORY)
    private readonly repo: AuthRepository,
    @Inject(ACCOUNT_QUERY_PORT)
    private readonly accounts: AccountQueryPort,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
    private readonly cfg: JwtConfig,
  ) {}

  async issueTokens(
    account: AccountView,
    tokenVersion: number,
    options?: { familyId?: string; manager?: EntityManager },
  ): Promise<{ tokens: AuthTokens; refreshTokenId: Id }> {
    const now = this.clock.now();
    const rawRefresh = randomBytes(32).toString('base64url');
    const refreshHash = this.hashRefresh(rawRefresh);
    const familyId = options?.familyId ?? randomUUID();
    const expiresAt = new Date(now.getTime() + this.cfg.refreshTtlSeconds * 1000);

    const refreshTokenId = await this.repo.insertRefreshToken(
      {
        accountId: account.id,
        familyId,
        tokenHash: refreshHash,
        issuedAt: now,
        expiresAt,
      },
      options?.manager,
    );

    const accessToken = await this.signAccessToken(account, tokenVersion);

    return {
      refreshTokenId,
      tokens: {
        accessToken,
        refreshToken: rawRefresh,
        expiresIn: this.cfg.accessTtlSeconds,
      },
    };
  }

  async signAccessToken(account: AccountView, tokenVersion: number): Promise<string> {
    const payload = {
      sub: account.id,
      role: account.role,
      jti: randomUUID(),
      ver: tokenVersion,
    };

    return this.jwt.signAsync(payload, {
      secret: this.cfg.accessSecret,
      expiresIn: this.cfg.accessTtlSeconds,
      issuer: this.cfg.issuer,
      audience: this.cfg.audience,
    });
  }

  async verifyAccessToken(raw: string): Promise<AccessClaims> {
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(raw, {
        secret: this.cfg.accessSecret,
        issuer: this.cfg.issuer,
        audience: this.cfg.audience,
      });
    } catch {
      throw new UnauthenticatedError('Invalid or expired access token');
    }

    const currentVersion = await this.repo.getTokenVersion(claims.sub);
    if (currentVersion === null || currentVersion !== claims.ver) {
      throw new UnauthenticatedError('Access token has been revoked');
    }

    return claims;
  }

  async rotateRefreshToken(
    raw: string,
    manager?: EntityManager,
  ): Promise<{ accountId: Id; tokens: AuthTokens }> {
    const hash = this.hashRefresh(raw);
    const existing = await this.repo.findRefreshTokenByHash(hash, manager);
    if (!existing) {
      throw new RefreshTokenInvalidError();
    }

    if (existing.revokedAt !== null) {
      await this.repo.revokeFamily(existing.familyId, manager);
      throw new RefreshTokenReuseError();
    }

    if (existing.expiresAt.getTime() <= this.clock.now().getTime()) {
      throw new RefreshTokenInvalidError();
    }

    const account = await this.accounts.findById(existing.accountId, manager);
    if (!account) {
      throw new RefreshTokenInvalidError();
    }

    const tokenVersion = await this.repo.getTokenVersion(account.id, manager);
    if (tokenVersion === null) {
      throw new RefreshTokenInvalidError();
    }

    const { tokens, refreshTokenId } = await this.issueTokens(account, tokenVersion, {
      familyId: existing.familyId,
      manager,
    });
    await this.repo.revokeRefreshToken(existing.id, refreshTokenId, manager);

    return { accountId: account.id, tokens };
  }

  async revokeRefreshToken(raw: string, manager?: EntityManager): Promise<void> {
    const hash = this.hashRefresh(raw);
    const existing = await this.repo.findRefreshTokenByHash(hash, manager);
    if (existing) {
      await this.repo.revokeFamily(existing.familyId, manager);
    }
  }

  async revokeAll(accountId: Id, manager?: EntityManager): Promise<void> {
    await this.repo.revokeAllForAccount(accountId, manager);
    await this.repo.bumpTokenVersion(accountId, manager);
  }

  private hashRefresh(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
