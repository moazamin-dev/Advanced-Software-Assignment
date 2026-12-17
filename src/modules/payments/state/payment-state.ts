export enum PaymentState {
  INITIATED = 'INITIATED',
  FUNDS_HELD = 'FUNDS_HELD',
  SENT_TO_BILLER = 'SENT_TO_BILLER',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  UNKNOWN = 'UNKNOWN',
  REJECTED = 'REJECTED',
  REFUNDED = 'REFUNDED',
}

export type PaymentFromState = PaymentState | null;

export interface PaymentTransitionRecord {
  readonly fromState: PaymentFromState;
  readonly toState: PaymentState;
  readonly trigger: string;
  readonly actorId: string;
  readonly occurredAt: Date;
}

export interface PaymentStateSnapshot {
  readonly state: PaymentState;
  readonly transitions: readonly PaymentTransitionRecord[];
}

export const FINAL_PAYMENT_STATES: readonly PaymentState[] = [
  PaymentState.COMPLETED,
  PaymentState.REJECTED,
  PaymentState.REFUNDED,
];

/** Only these transitions are legal. No Unknown -> Refunded edge. */
export const LEGAL_PAYMENT_TRANSITIONS: Readonly<Record<PaymentState, readonly PaymentState[]>> = {
  [PaymentState.INITIATED]: [PaymentState.FUNDS_HELD, PaymentState.REJECTED],
  [PaymentState.FUNDS_HELD]: [PaymentState.SENT_TO_BILLER],
  [PaymentState.SENT_TO_BILLER]: [PaymentState.COMPLETED, PaymentState.FAILED, PaymentState.UNKNOWN],
  [PaymentState.UNKNOWN]: [PaymentState.COMPLETED, PaymentState.FAILED],
  [PaymentState.FAILED]: [PaymentState.REFUNDED],
  [PaymentState.COMPLETED]: [],
  [PaymentState.REJECTED]: [],
  [PaymentState.REFUNDED]: [],
};

export class IllegalPaymentTransitionError extends Error {
  constructor(from: PaymentFromState, to: PaymentState) {
    super(`Illegal payment transition: ${from ?? 'NEW'} -> ${to}`);
    this.name = 'IllegalPaymentTransitionError';
  }
}

export function isFinalPaymentState(state: PaymentState): boolean {
  return FINAL_PAYMENT_STATES.includes(state);
}

export function isLegalPaymentTransition(from: PaymentFromState, to: PaymentState): boolean {
  if (from === null) return to === PaymentState.INITIATED;
  return LEGAL_PAYMENT_TRANSITIONS[from].includes(to);
}

export function assertLegalPaymentTransition(from: PaymentFromState, to: PaymentState): void {
  if (!isLegalPaymentTransition(from, to)) {
    throw new IllegalPaymentTransitionError(from, to);
  }
}

export function createInitiatedState(actorId: string, occurredAt: Date): PaymentStateSnapshot {
  return {
    state: PaymentState.INITIATED,
    transitions: [
      {
        fromState: null,
        toState: PaymentState.INITIATED,
        trigger: 'PAYMENT_INITIATED',
        actorId,
        occurredAt,
      },
    ],
  };
}

/** Returns a new snapshot; the input snapshot and its transition log are never mutated. */
export function transitionPayment(
  current: PaymentStateSnapshot,
  toState: PaymentState,
  trigger: string,
  actorId: string,
  occurredAt: Date,
): PaymentStateSnapshot {
  assertLegalPaymentTransition(current.state, toState);
  return {
    state: toState,
    transitions: [
      ...current.transitions,
      { fromState: current.state, toState, trigger, actorId, occurredAt },
    ],
  };
}
