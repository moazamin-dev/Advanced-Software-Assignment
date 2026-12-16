/**
 * Biller Integration contracts.
 *
 * These types are the only surface the rest of PayLink may depend on when
 * talking to an external biller. Every protocol-specific detail (REST/JSON,
 * SOAP/XML, CSV batch, signed requests, ...) stays behind a BillerAdapter
 * implementation so that adding or changing a biller touches only the
 * Biller Integration module plus configuration (NFR-4).
 *
 * Money is carried as an exact decimal string (EGP, 2 dp). JavaScript
 * `number` is never used for monetary values (NFR-9).
 */

/** Biller identifier, e.g. `ELECTROCO`, `AQUACO`, `TOPUPNET`, `NETCO`. */
export type BillerCode = string;

/** Exact decimal amount encoded as a string, e.g. `"102.50"`. */
export type DecimalAmount = string;

/** Currency is fixed to Egyptian pounds for Phase 1. */
export type Currency = 'EGP';

/** Values the customer must supply for a biller service, keyed by field name. */
export type BillerInputFields = Readonly<Record<string, string>>;

/** Request for a bill inquiry (amount lookup) sent to a biller. */
export interface BillInquiryRequest {
  readonly billerCode: BillerCode;
  readonly serviceCode: string;
  readonly subscriberIdentifier: string;
  readonly inputFields: BillerInputFields;
}

/** A biller's answer to an inquiry. The amount is locked by the quote. */
export interface BillQuote {
  readonly quoteId: string;
  readonly billerCode: BillerCode;
  readonly serviceCode: string;
  readonly subscriberIdentifier: string;
  readonly billAmount: DecimalAmount;
  readonly currency: Currency;
  readonly expiresAt: Date;
  readonly rawResponse?: unknown;
}

/** Request to actually pay a bill at the biller. */
export interface BillerPaymentRequest {
  readonly paymentRef: string;
  readonly billerCode: BillerCode;
  readonly quoteId: string;
  readonly subscriberIdentifier: string;
  readonly amount: DecimalAmount;
  readonly currency: Currency;
}

/**
 * Adapter-level outcome. The payment domain maps these onto its own state
 * machine. `UNKNOWN` means "no valid answer" and must never be treated as a
 * refusal (funds stay held).
 */
export type BillerOutcome = 'COMPLETED' | 'FAILED' | 'UNKNOWN';

/** Result of a payment or status query at the biller boundary. */
export interface BillerResult {
  readonly outcome: BillerOutcome;
  readonly billerReference?: string;
  readonly message?: string;
  readonly rawResponse?: unknown;
}

/** One adapter per biller protocol. */
export interface BillerAdapter {
  readonly billerCode: BillerCode;
  inquire(request: BillInquiryRequest): Promise<BillQuote>;
  pay(request: BillerPaymentRequest): Promise<BillerResult>;
  queryStatus(billerReference: string): Promise<BillerResult>;
}
