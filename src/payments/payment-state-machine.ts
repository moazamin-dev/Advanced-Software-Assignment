import { PaymentState, PAYMENT_STATES } from './payment.contract';

/**
 * Authoritative transition matrix. `FAILED` is transient (it must refund);
 * `COMPLETED`, `REJECTED`, and `REFUNDED` are terminal.
 */
export const LEGAL_PAYMENT_TRANSITIONS: Readonly<
  Record<PaymentState, readonly PaymentState[]>
> = {
  INITIATED: ['FUNDS_HELD', 'REJECTED'],
  FUNDS_HELD: ['SENT_TO_BILLER'],
  SENT_TO_BILLER: ['COMPLETED', 'FAILED', 'UNKNOWN'],
  UNKNOWN: ['COMPLETED', 'FAILED'],
  FAILED: ['REFUNDED'],
  COMPLETED: [],
  REJECTED: [],
  REFUNDED: [],
};

export const TERMINAL_PAYMENT_STATES = [
  'COMPLETED',
  'REJECTED',
  'REFUNDED',
] as const;

export type TerminalPaymentState = (typeof TERMINAL_PAYMENT_STATES)[number];

/** Raised when a state change is not in the legal transition matrix. */
export class IllegalPaymentTransitionError extends Error {
  constructor(
    readonly fromState: PaymentState,
    readonly toState: PaymentState,
  ) {
    super(`Illegal payment transition ${fromState} -> ${toState}`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isPaymentState(value: unknown): value is PaymentState {
  return (
    typeof value === 'string' &&
    (PAYMENT_STATES as readonly string[]).includes(value)
  );
}

export function isTerminalPaymentState(
  state: PaymentState,
): state is TerminalPaymentState {
  return (TERMINAL_PAYMENT_STATES as readonly PaymentState[]).includes(state);
}

export function canTransition(
  fromState: PaymentState,
  toState: PaymentState,
): boolean {
  return LEGAL_PAYMENT_TRANSITIONS[fromState].includes(toState);
}

export function assertPaymentTransition(
  fromState: PaymentState,
  toState: PaymentState,
): void {
  if (!canTransition(fromState, toState)) {
    throw new IllegalPaymentTransitionError(fromState, toState);
  }
}
