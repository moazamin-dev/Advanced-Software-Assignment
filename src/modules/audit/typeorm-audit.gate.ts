import { Injectable } from '@nestjs/common';
import { ActorType } from '../../common/contracts/enums';
import { Money } from '../../common/money/money';
import { AuditGate } from '../payments/orchestration/payment-orchestration';
import { AuditRepository } from './audit.repository';

@Injectable()
export class TypeOrmAuditGate implements AuditGate {
  constructor(private readonly audit: AuditRepository) {}

  async record(input: {
    type: 'REJECTED' | 'HOLD' | 'CAPTURE' | 'COMMISSION' | 'RELEASE' | 'COMPLETED' | 'UNKNOWN';
    actorId: string;
    paymentRef: string;
    amount: Money;
    reason?: string;
    occurredAt: Date;
  }): Promise<void> {
    await this.audit.append({
      actorId: input.actorId === 'SYSTEM' ? null : input.actorId,
      actorType: input.actorId === 'SYSTEM' ? ActorType.SYSTEM : ActorType.CUSTOMER,
      action: input.type,
      targetTable: 'payments',
      targetId: input.paymentRef,
      referenceCode: input.paymentRef,
      triggerSource: input.type,
      reason: input.reason ?? null,
      afterJson: JSON.stringify({ amount: input.amount.toString() }),
      occurredAt: input.occurredAt,
    });
  }
}
