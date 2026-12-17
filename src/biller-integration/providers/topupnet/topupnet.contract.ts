import { Currency } from '../../contracts';

/**
 * TopUpNet async REST/JSON wire contract. Amounts cross this boundary in
 * integer piasters; callbacks carry the same PayLink reference.
 */

export const TOPUPNET_BILLER_CODE = 'TOPUPNET';

export const TOPUPNET_PATHS = {
  inquiry: '/v2/topup/inquiry',
  payment: '/v2/topup/payment',
  status: '/v2/topup/status',
} as const;

export type TopUpNetPath =
  (typeof TOPUPNET_PATHS)[keyof typeof TOPUPNET_PATHS];

export type TopUpNetWireStatus =
  | 'ACCEPTED'
  | 'CONFIRMED'
  | 'REFUSED'
  | 'PENDING';

export interface TopUpNetInquiryRequest {
  readonly serviceCode: string;
  readonly subscriberIdentifier: string;
  readonly inputFields: Readonly<Record<string, string>>;
}

export interface TopUpNetPaymentRequest {
  readonly paylinkReference: string;
  readonly quoteId: string;
  readonly subscriberIdentifier: string;
  readonly amountPiasters: number;
  readonly currency: Currency;
}

export interface TopUpNetStatusRequest {
  readonly paylinkReference: string;
}

/** Raised when TopUpNet's JSON cannot be interpreted. */
export class TopUpNetResponseError extends Error {
  constructor(
    message: string,
    readonly response?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
