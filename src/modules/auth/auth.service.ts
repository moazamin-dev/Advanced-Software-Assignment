import { Inject, Injectable } from '@nestjs/common';
import { ActorType, AuditAction, Role } from '../../common/contracts/enums';
import type { AuditWriter, ClockPort, TransactionRunner } from '../../common/contracts/ports';
import type { AuthRepository } from '../../common/contracts/repositories';
import {
  AUDIT_WRITER,
  AUTH_REPOSITORY,
  CLOCK_PORT,
  PASSWORD_HASHER,
  TRANSACTION_RUNNER,
} from '../../common/contracts/tokens';
import type { AccountView, AuthenticatedActor } from '../../common/contracts/views';
import {
  AccountLockedError,
  ConflictError,
  DuplicateMobileError,
  InvalidCredentialsError,
} from '../../common/errors/errors';
import { normalizeEgyptianMobile } from '../../common/validation/validators';
import { AccountsService, roleToActorType } from '../accounts/accounts.service';
import { WalletsService } from '../wallets/wallets.service';
import { DEFAULT_AUTH_SETTINGS, OTP_PURPOSE_REGISTRATION } from './auth.constants';
import { OtpService } from './otp.service';
import type { PasswordHasher } from './password-hasher';
import { AuthTokens, TokenService } from './token.service';

export interface RegisterInput {
  mobile: string;
  otp: string;
  password: string;
  fullName: string;
}

export interface LoginInput {
  mobile: string;
  password: string;
}

export interface AuthResult {
  tokens: AuthTokens;
  account: AccountView;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly accounts: AccountsService,
    private readonly wallets: WalletsService,
    @Inject(AUTH_REPOSITORY)
    private readonly authRepo: AuthRepository,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    @Inject(PASSWORD_HASHER)
    private readonly hasher: PasswordHasher,
    @Inject(AUDIT_WRITER)
    private readonly audit: AuditWriter,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
  ) {}

  async requestRegistrationOtp(
    mobile: string,
  ): Promise<{ expiresAt: Date; resendAfterSeconds: number }> {
    const normalized = normalizeEgyptianMobile(mobile);
    const existing = await this.accounts.findByMobile(normalized);
    if (existing) {
      throw new DuplicateMobileError();
    }
    return this.otp.requestRegistrationOtp(normalized);
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const normalized = normalizeEgyptianMobile(input.mobile);
    const otpId = await this.otp.verify(normalized, input.otp, OTP_PURPOSE_REGISTRATION);
    const passwordHash = await this.hasher.hash(input.password);
    const now = this.clock.now();

    const { account, tokens } = await this.tx.run(async (manager) => {
      await this.otp.consume(otpId, manager);

      const created = await this.accounts.createAccount(
        {
          mobile: normalized,
          fullName: input.fullName,
          role: Role.CUSTOMER,
        },
        manager,
      );

      await this.authRepo.insertCredential(
        {
          accountId: created.id,
          passwordHash,
          hashAlgorithm: 'scrypt',
          passwordUpdatedAt: now,
        },
        manager,
      );

      await this.wallets.ensureWallet(created.id, manager);

      const issued = await this.tokens.issueTokens(created, 0, { manager });
      return { account: created, tokens: issued.tokens };
    });

    return { account, tokens };
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const normalized = normalizeEgyptianMobile(input.mobile);
    const now = this.clock.now();

    const account = await this.accounts.findByMobile(normalized);
    if (!account) {
      await this.audit.write({
        actor: { id: null, type: ActorType.SYSTEM },
        action: AuditAction.loginFailed,
        targetTable: 'accounts',
        targetId: normalized,
        reason: 'Unknown mobile number',
      });
      throw new InvalidCredentialsError();
    }

    const credential = await this.authRepo.findCredentialByAccountId(account.id);
    if (!credential) {
      throw new InvalidCredentialsError();
    }

    if (credential.lockedUntil && credential.lockedUntil.getTime() > now.getTime()) {
      throw new AccountLockedError(credential.lockedUntil);
    }

    const passwordValid = await this.hasher.verify(input.password, credential.passwordHash);
    if (!passwordValid) {
      const nextAttempts = credential.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= DEFAULT_AUTH_SETTINGS.maxFailedLogins;
      const lockedUntil = shouldLock
        ? new Date(now.getTime() + DEFAULT_AUTH_SETTINGS.lockoutMinutes * 60 * 1000)
        : null;

      await this.tx.run(async (manager) => {
        await this.authRepo.updateLoginState(
          account.id,
          {
            failedLoginAttempts: nextAttempts,
            lockedUntil,
            lastLoginAt: credential.lastLoginAt,
          },
          manager,
        );
        await this.audit.write(
          {
            actor: { id: account.id, type: roleToActorType(account.role) },
            action: AuditAction.loginFailed,
            targetTable: 'accounts',
            targetId: account.id,
            reason: shouldLock ? 'Account locked after max failed attempts' : 'Invalid password',
          },
          manager,
        );
      });

      throw new InvalidCredentialsError();
    }

    const newHash = this.hasher.needsRehash(credential.passwordHash)
      ? await this.hasher.hash(input.password)
      : null;

    const issued = await this.tx.run(async (manager) => {
      await this.authRepo.updateLoginState(
        account.id,
        {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
        manager,
      );

      if (newHash) {
        await this.authRepo.updatePasswordHash(account.id, newHash, 'scrypt', manager);
      }

      const tokenResult = await this.tokens.issueTokens(account, credential.tokenVersion, {
        manager,
      });

      await this.audit.write(
        {
          actor: { id: account.id, type: roleToActorType(account.role) },
          action: AuditAction.loginSucceeded,
          targetTable: 'accounts',
          targetId: account.id,
          after: { accountId: account.id, mobile: account.mobile },
        },
        manager,
      );

      return tokenResult;
    });

    return { account, tokens: issued.tokens };
  }

  async refresh(rawRefreshToken: string): Promise<AuthResult> {
    const { accountId, tokens } = await this.tx.run((manager) =>
      this.tokens.rotateRefreshToken(rawRefreshToken, manager),
    );
    const account = await this.accounts.findById(accountId);
    if (!account) {
      throw new InvalidCredentialsError();
    }
    return { account, tokens };
  }

  async logout(actor: AuthenticatedActor, rawRefreshToken?: string): Promise<void> {
    await this.tx.run(async (manager) => {
      if (rawRefreshToken) {
        await this.tokens.revokeRefreshToken(rawRefreshToken, manager);
      } else {
        await this.authRepo.revokeAllForAccount(actor.accountId, manager);
      }
      await this.authRepo.bumpTokenVersion(actor.accountId, manager);
    });
  }

  async bootstrapAdmin(input: {
    mobile: string;
    password: string;
    fullName: string;
  }): Promise<{ created: boolean }> {
    const normalized = normalizeEgyptianMobile(input.mobile);
    const existing = await this.accounts.findByMobile(normalized);
    if (existing) {
      if (existing.role === Role.ADMIN) {
        return { created: false };
      }
      throw new ConflictError('Mobile number already belongs to a non-admin account');
    }

    const passwordHash = await this.hasher.hash(input.password);
    const now = this.clock.now();

    await this.tx.run(async (manager) => {
      const created = await this.accounts.createVerifiedAdmin(
        {
          mobile: normalized,
          fullName: input.fullName.trim(),
        },
        manager,
      );

      await this.authRepo.insertCredential(
        {
          accountId: created.id,
          passwordHash,
          hashAlgorithm: 'scrypt',
          passwordUpdatedAt: now,
        },
        manager,
      );

      await this.wallets.ensureWallet(created.id, manager);

      await this.audit.write(
        {
          actor: { id: null, type: ActorType.SYSTEM },
          action: AuditAction.adminBootstrap,
          targetTable: 'accounts',
          targetId: created.id,
          after: AccountsService.toResponse(created),
        },
        manager,
      );
    });

    return { created: true };
  }
}
