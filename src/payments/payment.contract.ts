/**
 * Payment-domain foundation contracts.
 *
 * States mirror the authoritative payment state machine. Money is carried as
 * exact EGP decimal strings (never JavaScript numbers).
 */

export const PAYMENT_STATES = [
  'INITIATED',
  'FUNDS_HELD',
  'SENT_TO_BILLER',
  'COMPLETED',
  'FAILED',
  'UNKNOWN',
  'REFUNDED',
  'REJECTED',
] as const;

export type PaymentState = (typeof PAYMENT_STATES)[number];

export interface PaymentRecord {
  readonly id: string;
  readonly paymentRef: string;
  readonly billerCode: string;
  readonly customerId: string;
  readonly agentId?: string;
  readonly state: PaymentState;
  readonly principalAmount: string;
  readonly serviceFee: string;
  readonly totalAmount: string;
  readonly commissionAmount: string;
  readonly currency: 'EGP';
  readonly billerReference?: string;
  readonly failureReason?: string;
  readonly createdAt: Date;
  readonly finalizedAt?: Date;
}

/** One immutable row of the payment transition history. */
export interface PaymentTransition {
  readonly paymentId: string;
  readonly fromState: PaymentState;
  readonly toState: PaymentState;
  readonly trigger: string;
  readonly actorId?: string;
  readonly occurredAt: Date;
}

/** Raised when a transition targets a payment that does not exist. */
export class PaymentNotFoundError extends Error {
  constructor(readonly paymentId: string) {
    super(`Payment "${paymentId}" was not found`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
