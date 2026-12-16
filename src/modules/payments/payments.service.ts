import { Injectable } from '@nestjs/common';
import { CreatePaymentRequest, PaymentRequestContextLoader } from './integration/payment-request-context.loader';
import { PaymentOrchestrator, PaymentProcessResult } from './orchestration/payment-orchestration';
import { PaymentUnitOfWork } from './persistence/payment-unit-of-work';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly unitOfWork: PaymentUnitOfWork,
    private readonly orchestrator: PaymentOrchestrator,
    private readonly contextLoader: PaymentRequestContextLoader,
  ) {}

  /** Everything for one payment request runs in a single DB transaction. */
  async pay(request: CreatePaymentRequest, idempotencyKey: string, now = new Date()): Promise<PaymentProcessResult> {
    return this.unitOfWork.run(async () => {
      const context = await this.contextLoader.load(request, now);
      return this.orchestrator.process({
        actorId: context.actorId,
        customerId: context.customerId,
        payerId: context.payerId,
        payerWalletId: context.payerWalletId,
        payerRole: context.payerRole,
        quoteId: request.quoteId,
        idempotencyKey,
        requestPayload: {
          quoteId: request.quoteId,
          customerId: context.customerId,
          payerId: context.payerId,
        },
        fraud: context.fraud,
        now,
      });
    });
  }
}
