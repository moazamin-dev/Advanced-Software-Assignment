import { Injectable } from '@nestjs/common';
import { FraudGate } from '../payments/orchestration/payment-orchestration';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { FraudContext, FraudDecision, FraudCheckChain } from './fraud-check';

@Injectable()
export class FraudCheckGate implements FraudGate {
  private readonly chain = new FraudCheckChain();

  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async evaluate(context: FraudContext): Promise<FraudDecision> {
    await this.clearExpiredVelocityBlocks(context.now);
    const decision = this.chain.evaluate(context);

    if (decision.code === 'VELOCITY_LIMIT' && context.customer.accountId && decision.blockedUntil) {
      await this.unitOfWork.manager.query(
        `UPDATE accounts
            SET status = 'VELOCITY_BLOCKED',
                blocked_until = $2,
                block_reason = $3
          WHERE id = $1`,
        [context.customer.accountId, decision.blockedUntil, 'velocity limit'],
      );
    }
    return decision;
  }

  private async clearExpiredVelocityBlocks(now: Date): Promise<void> {
    await this.unitOfWork.manager.query(
      `UPDATE accounts
          SET status = 'ACTIVE', blocked_until = NULL, block_reason = NULL
        WHERE status = 'VELOCITY_BLOCKED' AND blocked_until IS NOT NULL AND blocked_until <= $1`,
      [now],
    );
  }
}
