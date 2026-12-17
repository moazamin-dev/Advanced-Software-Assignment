/**
 * TopUpNet callback boundary. Only safe, allowlisted fields leave the mapper;
 * raw provider payloads, secrets, and card data are never retained.
 */

export type TopUpNetCallbackOutcome = 'COMPLETED' | 'FAILED';

export type TopUpNetCallbackDisposition =
  | 'PROCESSED'
  | 'DUPLICATE'
  | 'CONFLICT';

export interface TopUpNetCallbackResult {
  readonly disposition: TopUpNetCallbackDisposition;
  readonly paylinkReference: string;
  readonly outcome: TopUpNetCallbackOutcome;
}

export interface TopUpNetCallbackRecord {
  readonly paylinkReference: string;
  readonly outcome: TopUpNetCallbackOutcome;
  readonly providerStatus: string;
  readonly billerReference?: string;
  readonly transactionId?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly sanitizedPayload: Readonly<Record<string, string>>;
}

/** Raised for a missing, malformed, or incorrect X-Signature. */
export class InvalidTopUpNetSignatureError extends Error {
  constructor() {
    super('TopUpNet callback signature is missing or invalid');
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when a callback cannot be safely correlated or normalized. */
export class InvalidTopUpNetCallbackError extends Error {
  constructor(reason: string) {
    super(`Invalid TopUpNet callback: ${reason}`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when a signed callback names a PayLink payment that does not exist. */
export class UnknownTopUpNetCallbackReferenceError extends Error {
  constructor(readonly paylinkReference: string) {
    super(`No payment exists for PayLink reference "${paylinkReference}"`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
