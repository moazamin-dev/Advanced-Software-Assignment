import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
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
  ConflictError,
  DuplicateMobileError,
  InvalidVerificationTransitionError,
  ValidationError,
  VelocityBlockedError,
  VerificationRequestNotFoundError,
} from '../../common/errors/errors';
import { isEgyptianMobile, normalizeEgyptianMobile } from '../../common/validation/validators';
import { AccountResponse, VerificationRequestResponse } from './dto/accounts.dto';
import { VerificationRequestEntity } from './entities/verification-request.entity';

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
    @Optional()
    @InjectRepository(VerificationRequestEntity)
    private readonly verificationRequests?: Repository<VerificationRequestEntity>,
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
    return this.tx.run((manager) =>
      this.upgradeToVerifiedInTx(actor, accountId, reason, manager),
    );
  }

  /** Shared by direct admin upgrades and approved verification requests (same transaction). */
  async upgradeToVerifiedInTx(
    actor: AuthenticatedActor,
    accountId: Id,
    reason: string,
    manager: EntityManager,
  ): Promise<AccountView> {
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
  }

  async requestVerification(
    actor: AuthenticatedActor,
    note?: string,
  ): Promise<VerificationRequestResponse> {
    return this.tx.run(async (manager) => {
      const account = await this.accounts.findById(actor.accountId, manager);
      if (!account) throw new AccountNotFoundError();
      if (account.verificationLevel === VerificationLevel.VERIFIED) {
        return emptyVerificationResponse(account.id, 'ALREADY_VERIFIED');
      }

      const repo = manager.getRepository(VerificationRequestEntity);
      const pending = await repo.findOne({
        where: { accountId: account.id, status: 'PENDING' },
        order: { requestedAt: 'DESC' },
      });
      if (pending) return toVerificationResponse(pending);

      let saved: VerificationRequestEntity;
      try {
        saved = await repo.save(
          repo.create({
            accountId: account.id,
            status: 'PENDING',
            note: note?.trim() || null,
            requestedAt: new Date(),
            decidedBy: null,
            decidedAt: null,
            decisionReason: null,
          }),
        );
      } catch (error) {
        // The partial unique index allows one PENDING request; a concurrent
        // request loses the race, so return the winner instead of failing.
        const winner = await repo.findOne({
          where: { accountId: account.id, status: 'PENDING' },
        });
        if (winner) return toVerificationResponse(winner);
        throw error;
      }
      await this.audit.write(
        {
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          action: AuditAction.accountVerificationRequested,
          targetTable: 'verification_requests',
          targetId: String(saved.id),
          reason: 'customer requested verified upgrade',
          after: toVerificationResponse(saved),
        },
        manager,
      );
      return toVerificationResponse(saved);
    });
  }

  async getMyVerificationRequest(
    actor: AuthenticatedActor,
  ): Promise<VerificationRequestResponse> {
    if (!this.verificationRequests) {
      return emptyVerificationResponse(actor.accountId, 'NONE');
    }
    const latest = await this.verificationRequests.findOne({
      where: { accountId: actor.accountId },
      order: { requestedAt: 'DESC' },
    });
    if (latest) return toVerificationResponse(latest);
    const account = await this.accounts.findById(actor.accountId);
    if (account?.verificationLevel === VerificationLevel.VERIFIED) {
      return emptyVerificationResponse(actor.accountId, 'ALREADY_VERIFIED');
    }
    return emptyVerificationResponse(actor.accountId, 'NONE');
  }

  async listVerificationRequests(status?: 'PENDING' | 'APPROVED' | 'DECLINED'): Promise<VerificationRequestResponse[]> {
    if (!this.verificationRequests) return [];
    const rows = await this.verificationRequests.find({
      where: status ? { status } : {},
      order: { requestedAt: 'DESC' },
      take: 100,
    });
    return rows.map(toVerificationResponse);
  }

  async decideVerificationRequest(
    actor: AuthenticatedActor,
    requestId: Id,
    decision: 'APPROVE' | 'DECLINE',
    reason: string,
  ): Promise<VerificationRequestResponse> {
    return this.tx.run(async (manager) => {
      const repo = manager.getRepository(VerificationRequestEntity);
      const request = await repo.findOne({
        where: { id: requestId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) throw new VerificationRequestNotFoundError();
      if (request.status !== 'PENDING') {
        throw new ConflictError('Verification request is already decided');
      }
      const account = await this.accounts.findById(request.accountId, manager);
      if (!account) throw new AccountNotFoundError();

      if (decision === 'APPROVE') {
        await this.upgradeToVerifiedInTx(actor, account.id, reason, manager);
        request.status = 'APPROVED';
      } else {
        request.status = 'DECLINED';
      }
      request.decidedBy = actor.accountId;
      request.decidedAt = new Date();
      request.decisionReason = reason;
      const saved = await repo.save(request);

      await this.audit.write(
        {
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          action:
            decision === 'APPROVE'
              ? AuditAction.accountVerificationApproved
              : AuditAction.accountVerificationDeclined,
          targetTable: 'verification_requests',
          targetId: String(saved.id),
          reason,
          before: { status: 'PENDING' },
          after: toVerificationResponse(saved),
        },
        manager,
      );
      return toVerificationResponse(saved);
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

function toVerificationResponse(entity: VerificationRequestEntity): VerificationRequestResponse {
  return {
    id: String(entity.id),
    accountId: String(entity.accountId),
    status: entity.status,
    note: entity.note,
    requestedAt: entity.requestedAt,
    decidedBy: entity.decidedBy,
    decidedAt: entity.decidedAt,
    decisionReason: entity.decisionReason,
  };
}

function emptyVerificationResponse(
  accountId: Id,
  status: VerificationRequestResponse['status'],
): VerificationRequestResponse {
  return {
    id: null,
    accountId: String(accountId),
    status,
    note: null,
    requestedAt: null,
    decidedBy: null,
    decidedAt: null,
    decisionReason: null,
  };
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
