import { Money } from '../../common/money/money';

export interface BillerInquiryRequest {
  billerCode: string;
  subscriberIdentifier: string;
  /** for TopUpNet the requested top-up principal is the bill amount */
  requestedAmount?: string;
}

export interface BillerInquiryResult {
  subscriberIdentifier: string;
  billAmount: Money;
  currency: 'EGP';
  billerReference?: string;
  accountName?: string;
}

export type BillerPaymentOutcome = 'SUCCESS' | 'REFUSED' | 'TIMEOUT' | 'MALFORMED';

export interface BillerPaymentRequest {
  paymentRef: string;
  billerCode: string;
  subscriberIdentifier: string;
  principal: Money;
}

export interface BillerStatusRequest {
  paymentRef: string;
  billerCode: string;
  subscriberIdentifier: string;
  billerReference?: string;
}

/** Structural match for the payment orchestrator port; kept here to preserve biller isolation. */
export interface BillerPaymentResult {
  readonly outcome: BillerPaymentOutcome;
  readonly billerReference?: string;
  readonly failureReason?: string;
  readonly rawResponse?: string;
}

export interface BillerAdapter {
  readonly billerCode: string;
  inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult>;
  pay(request: BillerPaymentRequest): Promise<BillerPaymentResult>;
  queryStatus(request: BillerStatusRequest): Promise<BillerPaymentResult>;
}
