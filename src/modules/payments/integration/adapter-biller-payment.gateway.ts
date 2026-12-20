import { Injectable, Optional } from '@nestjs/common';
import { Money } from '../../../common/money/money';
import { BillerAdapterFactory } from '../../../integrations/billers/biller-adapter.factory';
import { BillerFacade } from '../../../biller-integration/facade/biller.facade';
import { BillerAdapterNotFoundError } from '../../../biller-integration/contracts';
import { BillerPaymentGateway } from '../orchestration/payment-orchestration';

@Injectable()
export class AdapterBillerPaymentGateway implements BillerPaymentGateway {
  constructor(
    private readonly factory: BillerAdapterFactory,
    @Optional() private readonly billerFacade?: BillerFacade,
  ) {}

  async pay(input: {
    paymentRef: string;
    billerCode: string;
    subscriberIdentifier: string;
    principal: Money;
    quoteId?: string;
  }) {
    if (this.billerFacade) {
      try {
        return await this.callLiveFacade(input);
      } catch (err) {
        // Catalog-added billers without an integration adapter use the demo fallback.
        if (!(err instanceof BillerAdapterNotFoundError)) throw err;
      }
    }
    return this.factory.getAdapter(input.billerCode).pay({
      paymentRef: input.paymentRef,
      billerCode: input.billerCode,
      subscriberIdentifier: input.subscriberIdentifier,
      principal: input.principal,
    });
  }

  /** Bridges the payment domain onto the live biller-integration adapters (FR-15). */
  private async callLiveFacade(input: {
    paymentRef: string;
    billerCode: string;
    subscriberIdentifier: string;
    principal: Money;
    quoteId?: string;
  }) {
    const result = await this.billerFacade!.pay({
      paymentRef: input.paymentRef,
      billerCode: input.billerCode,
      quoteId: input.quoteId ?? input.paymentRef,
      subscriberIdentifier: input.subscriberIdentifier,
      amount: input.principal.roundToCents().toString(),
      currency: 'EGP',
    });

    if (result.outcome === 'COMPLETED') {
      return {
        outcome: 'SUCCESS' as const,
        billerReference: result.billerReference,
        rawResponse:
          result.rawResponse === undefined
            ? undefined
            : typeof result.rawResponse === 'string'
              ? result.rawResponse
              : JSON.stringify(result.rawResponse),
      };
    }
    if (result.outcome === 'FAILED') {
      return {
        outcome: 'REFUSED' as const,
        failureReason: result.message ?? 'biller refused',
        rawResponse:
          result.rawResponse === undefined
            ? undefined
            : typeof result.rawResponse === 'string'
              ? result.rawResponse
              : JSON.stringify(result.rawResponse),
      };
    }
    const malformed = /indeterminate|malformed|invalid/i.test(result.message ?? '');
    return {
      outcome: (malformed ? 'MALFORMED' : 'TIMEOUT') as 'MALFORMED' | 'TIMEOUT',
      billerReference: result.billerReference,
      failureReason: result.message ?? 'no valid biller answer',
      rawResponse:
        result.rawResponse === undefined
          ? undefined
          : typeof result.rawResponse === 'string'
            ? result.rawResponse
            : JSON.stringify(result.rawResponse),
    };
  }
}
