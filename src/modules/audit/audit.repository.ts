import { Injectable } from '@nestjs/common';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { AuditLogEntity } from './entities/audit-log.entity';

export interface NewAuditLog {
  actorId?: string | null;
  actorType: 'ACCOUNT' | 'SYSTEM';
  action: string;
  targetTable: string;
  targetId: string;
  reason?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  occurredAt?: Date;
}

/** Append-only audit repository. No update/delete methods by design. */
@Injectable()
export class AuditRepository {
  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async append(entry: NewAuditLog): Promise<void> {
    const entity = this.unitOfWork.manager.getRepository(AuditLogEntity).create({
      actorId: entry.actorId ?? null,
      actorType: entry.actorType,
      action: entry.action,
      targetTable: entry.targetTable,
      targetId: entry.targetId,
      reason: entry.reason ?? null,
      beforeJson: entry.beforeJson ?? null,
      afterJson: entry.afterJson ?? null,
      ...(entry.occurredAt ? { createdAt: entry.occurredAt } : {}),
    });
    await this.unitOfWork.manager.getRepository(AuditLogEntity).insert(entity);
  }
}
