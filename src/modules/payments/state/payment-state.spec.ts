import {
  IllegalPaymentTransitionError,
  PaymentState,
  assertLegalPaymentTransition,
  createInitiatedState,
  isFinalPaymentState,
  isLegalPaymentTransition,
  transitionPayment,
} from './payment-state';

describe('Payment state machine (FR-11 / FR-13)', () => {
  const actor = 'actor-1';
  const at = new Date('2026-12-15T10:00:00Z');

  it('permits exactly the documented happy-path transitions', () => {
    let lifecycle = createInitiatedState(actor, at);
    expect(lifecycle.state).toBe(PaymentState.INITIATED);

    lifecycle = transitionPayment(lifecycle, PaymentState.FUNDS_HELD, 'FUNDS_HELD', actor, at);
    lifecycle = transitionPayment(lifecycle, PaymentState.SENT_TO_BILLER, 'SENT_TO_BILLER', actor, at);
    lifecycle = transitionPayment(lifecycle, PaymentState.COMPLETED, 'BILLER_SUCCESS', actor, at);

    expect(lifecycle.state).toBe(PaymentState.COMPLETED);
    expect(lifecycle.transitions.map((t) => `${t.fromState ?? 'NEW'}->${t.toState}`)).toEqual([
      'NEW->INITIATED',
      'INITIATED->FUNDS_HELD',
      'FUNDS_HELD->SENT_TO_BILLER',
      'SENT_TO_BILLER->COMPLETED',
    ]);
  });

  it.each([
    [PaymentState.INITIATED, PaymentState.REJECTED],
    [PaymentState.FUNDS_HELD, PaymentState.SENT_TO_BILLER],
    [PaymentState.SENT_TO_BILLER, PaymentState.FAILED],
    [PaymentState.SENT_TO_BILLER, PaymentState.UNKNOWN],
    [PaymentState.UNKNOWN, PaymentState.COMPLETED],
    [PaymentState.UNKNOWN, PaymentState.FAILED],
    [PaymentState.FAILED, PaymentState.REFUNDED],
  ])('permits %s -> %s', (from, to) => {
    expect(isLegalPaymentTransition(from, to)).toBe(true);
  });

  it.each([
    [PaymentState.INITIATED, PaymentState.SENT_TO_BILLER],
    [PaymentState.FUNDS_HELD, PaymentState.COMPLETED],
    [PaymentState.UNKNOWN, PaymentState.REFUNDED],
    [PaymentState.COMPLETED, PaymentState.FAILED],
    [PaymentState.REJECTED, PaymentState.FUNDS_HELD],
    [PaymentState.REFUNDED, PaymentState.COMPLETED],
  ])('rejects %s -> %s', (from, to) => {
    expect(isLegalPaymentTransition(from, to)).toBe(false);
    expect(() => assertLegalPaymentTransition(from, to)).toThrow(IllegalPaymentTransitionError);
  });

  it('treats Completed, Rejected and Refunded as immutable final states', () => {
    expect(isFinalPaymentState(PaymentState.COMPLETED)).toBe(true);
    expect(isFinalPaymentState(PaymentState.REJECTED)).toBe(true);
    expect(isFinalPaymentState(PaymentState.REFUNDED)).toBe(true);
    expect(isFinalPaymentState(PaymentState.FAILED)).toBe(false);
    expect(isFinalPaymentState(PaymentState.UNKNOWN)).toBe(false);

    const completed = transitionPayment(
      transitionPayment(
        transitionPayment(
          createInitiatedState(actor, at),
          PaymentState.FUNDS_HELD,
          'hold',
          actor,
          at,
        ),
        PaymentState.SENT_TO_BILLER,
        'send',
        actor,
        at,
      ),
      PaymentState.COMPLETED,
      'success',
      actor,
      at,
    );

    expect(completed.state).toBe(PaymentState.COMPLETED);
    expect(() => transitionPayment(completed, PaymentState.FAILED, 'late failure', actor, at)).toThrow(
      IllegalPaymentTransitionError,
    );
    expect(() => transitionPayment(completed, PaymentState.REFUNDED, 'late refund', actor, at)).toThrow(
      IllegalPaymentTransitionError,
    );
  });

  it('does not mutate the previous snapshot when recording a transition', () => {
    const initiated = createInitiatedState(actor, at);
    const held = transitionPayment(initiated, PaymentState.FUNDS_HELD, 'hold', actor, at);

    expect(initiated.state).toBe(PaymentState.INITIATED);
    expect(initiated.transitions).toHaveLength(1);
    expect(held.transitions).toHaveLength(2);
    expect(held.transitions[1]).toEqual({
      fromState: PaymentState.INITIATED,
      toState: PaymentState.FUNDS_HELD,
      trigger: 'hold',
      actorId: actor,
      occurredAt: at,
    });
  });
});
