import { Inject, Injectable, Optional } from '@nestjs/common';
import { VerificationLevel } from '../../common/contracts/enums';
import type { RuntimeConfigPort } from '../../common/contracts/ports';
import { RUNTIME_CONFIG_PORT } from '../../common/contracts/tokens';
import { FraudGate } from '../payments/orchestration/payment-orchestration';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import {
  FraudContext,
  FraudDecision,
  FraudCheckChain,
  FraudLimits,
  defaultFraudHandlers,
} from './fraud-check';

@Injectable()
export class FraudCheckGate implements FraudGate {
  private readonly defaultChain = new FraudCheckChain();

  constructor(
    private readonly unitOfWork: PaymentUnitOfWork,
    @Optional()
    @Inject(RUNTIME_CONFIG_PORT)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  async evaluate(context: FraudContext): Promise<FraudDecision> {
    await this.clearExpiredVelocityBlocks(context.now);
    const chain = await this.resolveChain(context);
    const decision = chain.evaluate(context);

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

  /** Reads runtime-editable limits so admin config changes apply to new payments. */
  private async resolveChain(context: FraudContext): Promise<FraudCheckChain> {
    if (!this.runtimeConfig) return this.defaultChain;
    try {
      const level = context.customer.verificationLevel as VerificationLevel;
      const limits = await this.runtimeConfig.getLimits(level);
      const overrides: FraudLimits = {
        singlePaymentMin: limits.singlePaymentMin,
        singlePaymentMax: limits.singlePaymentMax,
        dailyPayment: { [level]: limits.dailyPayment },
      };
      return new FraudCheckChain(defaultFraudHandlers(overrides));
    } catch {
      // Configuration must never block a payment check: use the static rules.
      return this.defaultChain;
    }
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
