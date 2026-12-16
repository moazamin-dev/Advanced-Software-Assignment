import { Injectable } from '@nestjs/common';
import { RequeryAttempt, RequeryGate } from '../orchestration/payment-orchestration';
import { PaymentEntity } from '../entities/payment.entity';
import { RequeryScheduleEntity } from '../entities/requery-schedule.entity';
import { PaymentUnitOfWork } from './payment-unit-of-work';

@Injectable()
export class TypeOrmRequeryGate implements RequeryGate {
  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async schedule(input: { paymentRef: string; attempts: RequeryAttempt[] }): Promise<void> {
    const paymentId = await this.paymentId(input.paymentRef);
    const repo = this.unitOfWork.manager.getRepository(RequeryScheduleEntity);
    await repo.update({ paymentId, status: 'PENDING' }, { status: 'CANCELLED' });
    await repo.insert(
      input.attempts.map((attempt) => ({
        paymentId,
        attemptNumber: attempt.attemptNumber,
        scheduledAt: attempt.scheduledAt,
        status: attempt.status,
        executedAt: null,
      })),
    );
  }

  async cancel(input: { paymentRef: string }): Promise<void> {
    const paymentId = await this.paymentId(input.paymentRef);
    await this.unitOfWork.manager
      .getRepository(RequeryScheduleEntity)
      .update({ paymentId, status: 'PENDING' }, { status: 'CANCELLED' });
  }

  private async paymentId(paymentRef: string): Promise<string> {
    const payment = await this.unitOfWork.manager.getRepository(PaymentEntity).findOne({
      where: { paymentRef },
      select: { id: true },
    });
    if (!payment) throw new Error(`Payment not found: ${paymentRef}`);
    return String(payment.id);
  }
}
