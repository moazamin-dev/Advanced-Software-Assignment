import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  AccountStatus,
  ActorType,
  AuditAction,
  Role,
  VerificationLevel,
} from '../../common/contracts/enums';
import type {
  AccountQueryPort,
  AccountStatusPort,
  AuditWriter,
  TransactionRunner,
} from '../../common/contracts/ports';
import type { AccountsRepository } from '../../common/contracts/repositories';
import {
  ACCOUNTS_REPOSITORY,
  AUDIT_WRITER,
  TRANSACTION_RUNNER,
} from '../../common/contracts/tokens';
import type { AccountView, AuthenticatedActor, Id } from '../../common/contracts/views';
import {
  AccountBlockedError,
  AccountNotFoundError,
  DuplicateMobileError,
  InvalidVerificationTransitionError,
  ValidationError,
  VelocityBlockedError,
} from '../../common/errors/errors';
import { isEgyptianMobile, normalizeEgyptianMobile } from '../../common/validation/validators';
import { AccountResponse } from './dto/accounts.dto';

export interface NewAccountInput {
  mobile: string;
  fullName: string;
  role?: Role;
}

@Injectable()
export class AccountsService implements AccountQueryPort, AccountStatusPort {
  constructor(
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly accounts: AccountsRepository,
    @Inject(AUDIT_WRITER)
    private readonly audit: AuditWriter,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
  ) {}

  async createAccount(input: NewAccountInput, manager?: EntityManager): Promise<AccountView> {
    if (!isEgyptianMobile(input.mobile)) {
      throw new ValidationError('Invalid Egyptian mobile number', [
        { field: 'mobile', message: 'mobile must be a valid Egyptian mobile number' },
      ]);
    }

    const mobile = normalizeEgyptianMobile(input.mobile);
    const role = input.role ?? Role.CUSTOMER;

    const execute = async (m: EntityManager): Promise<AccountView> => {
      const existing = await this.accounts.findByMobile(mobile, m);
      if (existing) {
        throw new DuplicateMobileError();
      }

      const created = await this.accounts.insert(
        {
          mobile,
          fullName: input.fullName.trim(),
          role,
          verificationLevel: VerificationLevel.BASIC,
          status: AccountStatus.ACTIVE,
        },
        m,
      );

      await this.audit.write(
        {
          actor: { id: created.id, type: roleToActorType(created.role) },
          action: AuditAction.accountRegistered,
          targetTable: 'accounts',
          targetId: created.id,
          after: AccountsService.toResponse(created),
        },
        m,
      );

      return created;
    };

    if (manager) {
      return execute(manager);
    }
    return this.tx.run(execute);
  }

  async createVerifiedAdmin(
    input: { mobile: string; fullName: string },
    manager: EntityManager,
  ): Promise<AccountView> {
    const mobile = normalizeEgyptianMobile(input.mobile);
    return this.accounts.insert(
      {
        mobile,
        fullName: input.fullName.trim(),
        role: Role.ADMIN,
        verificationLevel: VerificationLevel.VERIFIED,
        status: AccountStatus.ACTIVE,
      },
      manager,
    );
  }

  async upgradeToVerified(
    actor: AuthenticatedActor,
    accountId: Id,
    reason: string,
  ): Promise<AccountView> {
    return this.tx.run(async (manager) => {
      const account = await this.accounts.findById(accountId, manager);
      if (!account) {
        throw new AccountNotFoundError();
      }

      if (account.status !== AccountStatus.ACTIVE) {
        throw new InvalidVerificationTransitionError();
      }

      if (account.verificationLevel === VerificationLevel.VERIFIED) {
        return account;
      }

      const updated = await this.accounts.updateVerification(
        accountId,
        VerificationLevel.VERIFIED,
        manager,
      );

      await this.audit.write(
        {
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          action: AuditAction.accountVerified,
          targetTable: 'accounts',
          targetId: updated.id,
          reason,
          before: AccountsService.toResponse(account),
          after: AccountsService.toResponse(updated),
        },
        manager,
      );

      return updated;
    });
  }

  async findById(id: Id, manager?: EntityManager): Promise<AccountView | null> {
    return this.accounts.findById(id, manager);
  }

  async findByMobile(mobile: string, manager?: EntityManager): Promise<AccountView | null> {
    const normalized = normalizeEgyptianMobile(mobile);
    return this.accounts.findByMobile(normalized, manager);
  }

  async assertCanMoveMoney(accountId: Id, manager?: EntityManager): Promise<AccountView> {
    const account = await this.accounts.findById(accountId, manager);
    if (!account) {
      throw new AccountNotFoundError();
    }
    if (account.status === AccountStatus.BLOCKED) {
      throw new AccountBlockedError(account.blockReason);
    }
    if (
      account.status === AccountStatus.VELOCITY_BLOCKED &&
      account.blockedUntil !== null &&
      account.blockedUntil.getTime() > Date.now()
    ) {
      throw new VelocityBlockedError(account.blockedUntil);
    }
    return account;
  }

  async block(
    actor: AuthenticatedActor,
    accountId: Id,
    reason: string,
    until?: Date,
    status: AccountStatus = AccountStatus.BLOCKED,
    manager?: EntityManager,
  ): Promise<AccountView> {
    if (status === AccountStatus.VELOCITY_BLOCKED && !until) {
      throw new ValidationError('VELOCITY_BLOCKED requires blockedUntil');
    }

    const execute = async (m: EntityManager): Promise<AccountView> => {
      const account = await this.accounts.findById(accountId, m);
      if (!account) {
        throw new AccountNotFoundError();
      }
      if (
        account.status === status &&
        (account.blockReason ?? null) === (reason ?? null) &&
        ((account.blockedUntil?.getTime() ?? null) === (until?.getTime() ?? null))
      ) {
        return account;
      }
      const updated = await this.accounts.updateStatus(
        accountId,
        status,
        { until: until ?? null, reason },
        m,
      );
      await this.audit.write(
        {
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          action: AuditAction.accountBlocked,
          targetTable: 'accounts',
          targetId: updated.id,
          reason,
          before: AccountsService.toResponse(account),
          after: AccountsService.toResponse(updated),
        },
        m,
      );
      return updated;
    };

    if (manager) {
      return execute(manager);
    }
    return this.tx.run(execute);
  }

  async unblock(
    actor: AuthenticatedActor,
    accountId: Id,
    reason?: string,
    manager?: EntityManager,
  ): Promise<AccountView> {
    const execute = async (m: EntityManager): Promise<AccountView> => {
      const account = await this.accounts.findById(accountId, m);
      if (!account) {
        throw new AccountNotFoundError();
      }
      if (account.status === AccountStatus.ACTIVE) {
        return account;
      }
      const updated = await this.accounts.updateStatus(
        accountId,
        AccountStatus.ACTIVE,
        { until: null, reason: null },
        m,
      );
      await this.audit.write(
        {
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          action: AuditAction.accountUnblocked,
          targetTable: 'accounts',
          targetId: updated.id,
          reason,
          before: AccountsService.toResponse(account),
          after: AccountsService.toResponse(updated),
        },
        m,
      );
      return updated;
    };

    if (manager) {
      return execute(manager);
    }
    return this.tx.run(execute);
  }

  static toResponse(account: AccountView): AccountResponse {
    return {
      id: account.id,
      mobile: account.mobile,
      fullName: account.fullName,
      role: account.role,
      verificationLevel: account.verificationLevel,
      status: account.status,
      createdAt: account.createdAt,
    };
  }
}

export function roleToActorType(role: Role): ActorType {
  switch (role) {
    case Role.CUSTOMER:
      return ActorType.CUSTOMER;
    case Role.AGENT:
      return ActorType.AGENT;
    case Role.ADMIN:
      return ActorType.ADMIN;
    case Role.SUPPORT:
      return ActorType.SUPPORT;
    case Role.FINANCE_ANALYST:
      return ActorType.FINANCE_ANALYST;
    case Role.AUDITOR:
      return ActorType.AUDITOR;
    default:
      return ActorType.SYSTEM;
  }
}
