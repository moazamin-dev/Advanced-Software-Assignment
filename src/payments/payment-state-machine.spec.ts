import { PaymentState } from './payment.contract';
import {
  assertPaymentTransition,
  canTransition,
  IllegalPaymentTransitionError,
  isTerminalPaymentState,
} from './payment-state-machine';

const legalTransitions: Array<[PaymentState, PaymentState]> = [
  ['INITIATED', 'FUNDS_HELD'],
  ['INITIATED', 'REJECTED'],
  ['FUNDS_HELD', 'SENT_TO_BILLER'],
  ['SENT_TO_BILLER', 'COMPLETED'],
  ['SENT_TO_BILLER', 'FAILED'],
  ['SENT_TO_BILLER', 'UNKNOWN'],
  ['UNKNOWN', 'COMPLETED'],
  ['UNKNOWN', 'FAILED'],
  ['FAILED', 'REFUNDED'],
];

const illegalTransitions: Array<[PaymentState, PaymentState]> = [
  ['INITIATED', 'COMPLETED'],
  ['FUNDS_HELD', 'COMPLETED'],
  ['UNKNOWN', 'REFUNDED'],
  ['FAILED', 'COMPLETED'],
  ['REFUNDED', 'FAILED'],
  ['COMPLETED', 'REFUNDED'],
];

describe('payment state machine', () => {
  it.each(legalTransitions)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertPaymentTransition(from, to)).not.toThrow();
  });

  it.each(illegalTransitions)('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertPaymentTransition(from, to)).toThrow(
      IllegalPaymentTransitionError,
    );
  });

  it('resolves Unknown to Completed', () => {
    expect(canTransition('UNKNOWN', 'COMPLETED')).toBe(true);
  });

  it('resolves Unknown through Failed to Refunded', () => {
    expect(canTransition('UNKNOWN', 'FAILED')).toBe(true);
    expect(canTransition('FAILED', 'REFUNDED')).toBe(true);
  });

  it('never allows a direct Unknown -> Refunded edge', () => {
    expect(canTransition('UNKNOWN', 'REFUNDED')).toBe(false);
  });

  it('treats Completed as strictly terminal', () => {
    const everyState: PaymentState[] = [
      'INITIATED',
      'FUNDS_HELD',
      'SENT_TO_BILLER',
      'COMPLETED',
      'FAILED',
      'UNKNOWN',
      'REFUNDED',
      'REJECTED',
    ];

    for (const state of everyState) {
      expect(canTransition('COMPLETED', state)).toBe(false);
    }
    expect(isTerminalPaymentState('COMPLETED')).toBe(true);
  });

  it('marks Rejected and Refunded terminal but keeps Failed transient', () => {
    expect(isTerminalPaymentState('REJECTED')).toBe(true);
    expect(isTerminalPaymentState('REFUNDED')).toBe(true);
    expect(isTerminalPaymentState('FAILED')).toBe(false);
    expect(isTerminalPaymentState('UNKNOWN')).toBe(false);
  });
});
