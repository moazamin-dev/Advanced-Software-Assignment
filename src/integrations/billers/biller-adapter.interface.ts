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

export interface BillerAdapter {
  readonly billerCode: string;
  inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult>;
}
