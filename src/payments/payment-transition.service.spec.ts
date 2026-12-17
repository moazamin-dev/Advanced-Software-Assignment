import {
  PaymentNotFoundError,
  PaymentRecord,
} from './payment.contract';
import { IllegalPaymentTransitionError } from './payment-state-machine';
import { PaymentTransitionService } from './payment-transition.service';
import { InMemoryPaymentRepository } from './testing/in-memory-payment.repository';

const occurredAt = new Date('2026-12-17T10:20:30.000Z');

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-2026-0000001',
    billerCode: 'ELECTROCO',
    customerId: 'customer-1',
    state: 'UNKNOWN',
    principalAmount: '100.00',
    serviceFee: '2.50',
    totalAmount: '102.50',
    commissionAmount: '1.00',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

describe('PaymentTransitionService', () => {
  let repository: InMemoryPaymentRepository;
  let publish: jest.Mock;
  let service: PaymentTransitionService;

  beforeEach(() => {
    repository = new InMemoryPaymentRepository([payment()]);
    publish = jest.fn();
    service = new PaymentTransitionService({
      repository,
      events: { publish },
      now: () => occurredAt,
    });
  });

  it('applies Unknown -> Completed, persists it, and publishes the event', async () => {
    const updated = await service.transition({
      paymentId: 'payment-1',
      toState: 'COMPLETED',
      trigger: 'settlement-paid',
    });

    expect(updated).toMatchObject({
      state: 'COMPLETED',
      finalizedAt: occurredAt,
    });
    expect(await repository.findById('payment-1')).toMatchObject({
      state: 'COMPLETED',
    });
    expect(await repository.listTransitions('payment-1')).toEqual([
      expect.objectContaining({
        fromState: 'UNKNOWN',
        toState: 'COMPLETED',
        trigger: 'settlement-paid',
      }),
    ]);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PAYMENT_STATE_CHANGED',
        transition: expect.objectContaining({ toState: 'COMPLETED' }),
      }),
    );
  });

  it('applies Unknown -> Failed -> Refunded', async () => {
    await service.transition({
      paymentId: 'payment-1',
      toState: 'FAILED',
      trigger: 'settlement-not-received',
      reason: 'biller confirmed non-receipt',
    });
    const refunded = await service.transition({
      paymentId: 'payment-1',
      toState: 'REFUNDED',
      trigger: 'refund-release',
    });

    expect(refunded.state).toBe('REFUNDED');
    expect(refunded.finalizedAt).toEqual(occurredAt);
    expect(await repository.listTransitions('payment-1')).toHaveLength(2);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('rejects a direct Unknown -> Refunded without side effects', async () => {
    await expect(
      service.transition({
        paymentId: 'payment-1',
        toState: 'REFUNDED',
        trigger: 'illegal-shortcut',
      }),
    ).rejects.toBeInstanceOf(IllegalPaymentTransitionError);

    expect(await repository.findById('payment-1')).toMatchObject({
      state: 'UNKNOWN',
    });
    expect(await repository.listTransitions('payment-1')).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
  });

  it('rejects any transition out of Completed', async () => {
    repository = new InMemoryPaymentRepository([
      payment({ state: 'COMPLETED' }),
    ]);
    service = new PaymentTransitionService({ repository, events: { publish } });

    await expect(
      service.transition({
        paymentId: 'payment-1',
        toState: 'REFUNDED',
        trigger: 'late-callback',
      }),
    ).rejects.toBeInstanceOf(IllegalPaymentTransitionError);

    expect(await repository.findById('payment-1')).toMatchObject({
      state: 'COMPLETED',
    });
    expect(publish).not.toHaveBeenCalled();
  });

  it('rejects an unknown payment', async () => {
    await expect(
      service.transition({
        paymentId: 'missing',
        toState: 'COMPLETED',
        trigger: 'settlement-paid',
      }),
    ).rejects.toBeInstanceOf(PaymentNotFoundError);
  });
});
