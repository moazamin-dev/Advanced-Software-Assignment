import { randomUUID } from 'node:crypto';
import { PaymentRecord, PaymentState } from '../payments/payment.contract';
import { PaymentRepository } from '../payments/payment.repository';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import {
  BillerCallbackRecord,
  BillerCallbackRepository,
} from './biller-callback.repository';
import {
  TopUpNetCallbackOutcome,
  TopUpNetCallbackResult,
  UnknownTopUpNetCallbackReferenceError,
} from './topupnet-callback.contract';
import { mapTopUpNetCallback } from './topupnet-callback.mapper';
import { TopUpNetCallbackSignatureService } from './topupnet-callback-signature.service';

export interface TopUpNetCallbackInput {
  readonly rawBody: string;
  readonly signature?: string;
  readonly body: unknown;
}

/**
 * Verifies, correlates, deduplicates, and applies a TopUpNet callback.
 * A conflicting callback is recorded and left unapplied; a duplicate is a
 * no-op. Both are successful (HTTP 200) outcomes.
 */
export class TopUpNetCallbackService {
  private readonly now: () => Date;

  constructor(
    private readonly signatureService: TopUpNetCallbackSignatureService,
    private readonly paymentRepository: PaymentRepository,
    private readonly transitionService: PaymentTransitionService,
    private readonly callbackRepository: BillerCallbackRepository,
    now: () => Date = () => new Date(),
  ) {
    this.now = now;
  }

  async handle(input: TopUpNetCallbackInput): Promise<TopUpNetCallbackResult> {
    this.signatureService.assertValid(input.rawBody, input.signature);

    const mapped = mapTopUpNetCallback(input.body);
    const payment = await this.paymentRepository.findByPaymentRef(
      mapped.paylinkReference,
    );
    if (!payment) {
      throw new UnknownTopUpNetCallbackReferenceError(
        mapped.paylinkReference,
      );
    }

    const receivedAt = this.now();
    const existing =
      await this.callbackRepository.findByPaylinkReference(
        mapped.paylinkReference,
      );

    if (existing) {
      if (existing.outcome === mapped.outcome) {
        return this.result('DUPLICATE', mapped);
      }
      await this.recordConflict(
        mapped.paylinkReference,
        mapped.outcome,
        existing.outcome,
        receivedAt,
      );
      return this.result('CONFLICT', mapped);
    }

    const currentOutcome = finalOutcome(payment);
    if (currentOutcome) {
      if (currentOutcome === mapped.outcome) {
        return this.result('DUPLICATE', mapped);
      }
      await this.recordConflict(
        mapped.paylinkReference,
        mapped.outcome,
        currentOutcome,
        receivedAt,
      );
      return this.result('CONFLICT', mapped);
    }

    await this.transitionService.transition({
      paymentId: payment.id,
      toState: mapped.outcome === 'COMPLETED' ? 'COMPLETED' : 'FAILED',
      trigger: 'topupnet-callback',
    });

    const record: BillerCallbackRecord = {
      id: randomUUID(),
      paylinkReference: mapped.paylinkReference,
      billerCode: 'TOPUPNET',
      outcome: mapped.outcome,
      billerReference: mapped.billerReference,
      transactionId: mapped.transactionId,
      sanitizedPayload: mapped.sanitizedPayload,
      receivedAt,
    };
    await this.callbackRepository.save(record);

    return this.result('PROCESSED', mapped);
  }

  private result(
    disposition: TopUpNetCallbackResult['disposition'],
    mapped: ReturnType<typeof mapTopUpNetCallback>,
  ): TopUpNetCallbackResult {
    return {
      disposition,
      paylinkReference: mapped.paylinkReference,
      outcome: mapped.outcome,
    };
  }

  private async recordConflict(
    paylinkReference: string,
    incomingOutcome: TopUpNetCallbackOutcome,
    existingOutcome: TopUpNetCallbackOutcome,
    recordedAt: Date,
  ): Promise<void> {
    await this.callbackRepository.recordDiscrepancy({
      id: randomUUID(),
      paylinkReference,
      reason: 'CONFLICTING_CALLBACK',
      existingOutcome,
      incomingOutcome,
      recordedAt,
    });
  }
}

function finalOutcome(
  payment: PaymentRecord,
): TopUpNetCallbackOutcome | undefined {
  return finalOutcomes[payment.state];
}

const finalOutcomes: Partial<
  Record<PaymentState, TopUpNetCallbackOutcome>
> = {
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  REFUNDED: 'FAILED',
};
