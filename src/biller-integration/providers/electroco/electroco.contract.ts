import { Currency } from '../../contracts';

/**
 * ElectroCo REST/JSON v2 wire contract. Amounts cross this boundary in
 * integer piasters and PayLink references are echoed verbatim.
 */

export const ELECTROCO_BILLER_CODE = 'ELECTROCO';

export const ELECTROCO_PATHS = {
  inquiry: '/v2/bills/inquiry',
  payment: '/v2/bills/payment',
  status: '/v2/bills/status',
} as const;

export type ElectroCoPath =
  (typeof ELECTROCO_PATHS)[keyof typeof ELECTROCO_PATHS];

export type ElectroCoWireStatus = 'CONFIRMED' | 'REFUSED' | 'PENDING';

export interface ElectroCoInquiryRequest {
  readonly serviceCode: string;
  readonly subscriberIdentifier: string;
  readonly inputFields: Readonly<Record<string, string>>;
}

export interface ElectroCoInquiryResponse {
  readonly billAmountPiasters?: number;
  readonly quoteId?: string;
  readonly expiresAt?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface ElectroCoPaymentRequest {
  readonly paylinkReference: string;
  readonly quoteId: string;
  readonly subscriberIdentifier: string;
  readonly amountPiasters: number;
  readonly currency: Currency;
}

export interface ElectroCoStatusRequest {
  readonly paylinkReference: string;
}

export interface ElectroCoResultResponse {
  readonly status?: ElectroCoWireStatus;
  readonly billerReference?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

/** Raised when ElectroCo answers with something that cannot be interpreted. */
export class ElectroCoResponseError extends Error {
  constructor(
    message: string,
    readonly response?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
