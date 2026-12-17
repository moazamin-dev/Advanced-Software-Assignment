import { Currency } from '../../contracts';

/** AquaCo SOAP/XML wire contract. Amounts cross this boundary in piasters. */

export const AQUACO_BILLER_CODE = 'AQUACO';
export const AQUACO_NAMESPACE = 'urn:paylink:aquaco';
export const AQUACO_SOAP_PATH = '/AquaCoService';

export type AquaCoWireStatus = 'CONFIRMED' | 'REFUSED' | 'PENDING';

export interface AquaCoInquiryRequest {
  readonly serviceCode: string;
  readonly subscriberIdentifier: string;
  readonly inputFields: Readonly<Record<string, string>>;
}

export interface AquaCoPaymentRequest {
  readonly paylinkReference: string;
  readonly quoteId: string;
  readonly subscriberIdentifier: string;
  readonly amountPiasters: number;
  readonly currency: Currency;
}

export interface AquaCoStatusRequest {
  readonly paylinkReference: string;
}

/** Raised when AquaCo's XML cannot be interpreted. */
export class AquaCoResponseError extends Error {
  constructor(
    message: string,
    readonly response?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
