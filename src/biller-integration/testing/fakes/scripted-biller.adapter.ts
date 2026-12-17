import {
  BillInquiryRequest,
  BillQuote,
  BillerAdapter,
  BillerCode,
  BillerPaymentRequest,
  BillerResult,
} from '../../contracts';

export interface ScriptedBillerResponses {
  inquiry?:
    | BillQuote
    | ((request: BillInquiryRequest) => BillQuote | Promise<BillQuote>);
  payment?:
    | BillerResult
    | ((
        request: BillerPaymentRequest,
      ) => BillerResult | Promise<BillerResult>);
  status?:
    | BillerResult
    | ((billerReference: string) => BillerResult | Promise<BillerResult>);
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Test double that records every call and answers from a small script.
 * Defaults are happy-path responses so a test only scripts what it cares about.
 */
export class ScriptedBillerAdapter implements BillerAdapter {
  readonly inquiryRequests: BillInquiryRequest[] = [];
  readonly paymentRequests: BillerPaymentRequest[] = [];
  readonly statusQueries: string[] = [];

  constructor(
    readonly billerCode: BillerCode,
    private readonly responses: ScriptedBillerResponses = {},
  ) {}

  async inquire(request: BillInquiryRequest): Promise<BillQuote> {
    this.inquiryRequests.push(request);
    const scripted = this.responses.inquiry;
    if (scripted) {
      return typeof scripted === 'function' ? scripted(request) : scripted;
    }
    return {
      quoteId: `quote-${request.subscriberIdentifier}`,
      billerCode: this.billerCode,
      serviceCode: request.serviceCode,
      subscriberIdentifier: request.subscriberIdentifier,
      billAmount: '100.00',
      currency: 'EGP',
      expiresAt: new Date(Date.now() + SEVEN_DAYS_MS),
    };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerResult> {
    this.paymentRequests.push(request);
    const scripted = this.responses.payment;
    if (scripted) {
      return typeof scripted === 'function' ? scripted(request) : scripted;
    }
    return {
      outcome: 'COMPLETED',
      billerReference: `biller-${request.paymentRef}`,
    };
  }

  async queryStatus(billerReference: string): Promise<BillerResult> {
    this.statusQueries.push(billerReference);
    const scripted = this.responses.status;
    if (scripted) {
      return typeof scripted === 'function'
        ? scripted(billerReference)
        : scripted;
    }
    return { outcome: 'UNKNOWN', billerReference };
  }
}
