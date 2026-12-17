import { PaymentRecord, PaymentState } from '../payments/payment.contract';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { InMemoryPaymentRepository } from '../payments/testing/in-memory-payment.repository';
import { signHmacSha256 } from '../biller-integration/shared/signing/hmac-signature';
import {
  InvalidTopUpNetSignatureError,
  UnknownTopUpNetCallbackReferenceError,
} from './topupnet-callback.contract';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { TopUpNetCallbackSignatureService } from './topupnet-callback-signature.service';
import { InMemoryBillerCallbackRepository } from './testing/in-memory-biller-callback.repository';

const SECRET = 'topupnet-callback-secret';
const NOW = new Date('2026-12-17T10:20:30.000Z');

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-2026-0000003',
    billerCode: 'TOPUPNET',
    customerId: 'customer-1',
    state: 'UNKNOWN',
    principalAmount: '50.00',
    serviceFee: '1.00',
    totalAmount: '51.00',
    commissionAmount: '0.40',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

function createHarness(state: PaymentState = 'UNKNOWN') {
  const record = payment({ state });
  const paymentRepository = new InMemoryPaymentRepository([record]);
  const publish = jest.fn();
  const transitionService = new PaymentTransitionService({
    repository: paymentRepository,
    events: { publish },
    now: () => NOW,
  });
  const callbackRepository = new InMemoryBillerCallbackRepository();
  const service = new TopUpNetCallbackService(
    new TopUpNetCallbackSignatureService(SECRET),
    paymentRepository,
    transitionService,
    callbackRepository,
    () => NOW,
  );

  return {
    record,
    paymentRepository,
    callbackRepository,
    publish,
    service,
  };
}

const successPayload = {
  paylinkReference: 'PL-2026-0000003',
  status: 'SUCCESS',
  billerReference: 'BILLER-REF-1',
  transactionId: 'TX-1',
};

function signedRequest(
  payload: Record<string, unknown>,
  signature?: string | null,
) {
  const rawBody = JSON.stringify(payload);
  return {
    rawBody,
    body: payload,
    signature:
      signature === null
        ? undefined
        : signature ?? signHmacSha256(rawBody, SECRET),
  };
}

describe('TopUpNetCallbackService', () => {
  it('applies a valid success callback exactly once', async () => {
    const harness = createHarness();

    const result = await harness.service.handle(signedRequest(successPayload));

    expect(result).toMatchObject({
      disposition: 'PROCESSED',
      outcome: 'COMPLETED',
      paylinkReference: successPayload.paylinkReference,
    });
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('COMPLETED');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(1);
    expect(harness.callbackRepository.all()).toHaveLength(1);
    expect(harness.publish).toHaveBeenCalledTimes(1);
  });

  it('applies a valid failure callback as FAILED', async () => {
    const harness = createHarness();

    const result = await harness.service.handle(
      signedRequest({ ...successPayload, status: 'FAILED' }),
    );

    expect(result).toMatchObject({
      disposition: 'PROCESSED',
      outcome: 'FAILED',
    });
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('FAILED');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(1);
  });

  it.each([null, '', 'not-hex', '0'.repeat(64)])(
    'rejects a missing, malformed, or wrong signature (%p) without state changes',
    async (signature) => {
      const harness = createHarness();

      await expect(
        harness.service.handle(signedRequest(successPayload, signature)),
      ).rejects.toBeInstanceOf(InvalidTopUpNetSignatureError);

      expect(
        (await harness.paymentRepository.findById('payment-1'))?.state,
      ).toBe('UNKNOWN');
      expect(
        await harness.paymentRepository.listTransitions('payment-1'),
      ).toHaveLength(0);
      expect(harness.callbackRepository.all()).toHaveLength(0);
      expect(harness.publish).not.toHaveBeenCalled();
    },
  );

  it('rejects a signature made with the wrong secret', async () => {
    const harness = createHarness();
    const rawBody = JSON.stringify(successPayload);

    await expect(
      harness.service.handle({
        rawBody,
        body: successPayload,
        signature: signHmacSha256(rawBody, 'wrong-secret'),
      }),
    ).rejects.toBeInstanceOf(InvalidTopUpNetSignatureError);

    expect(harness.callbackRepository.all()).toHaveLength(0);
    expect(harness.publish).not.toHaveBeenCalled();
  });

  it('rejects an unknown paylinkReference', async () => {
    const harness = createHarness();
    const payload = {
      ...successPayload,
      paylinkReference: 'PL-UNKNOWN',
    };

    await expect(
      harness.service.handle(signedRequest(payload)),
    ).rejects.toBeInstanceOf(UnknownTopUpNetCallbackReferenceError);

    expect(harness.callbackRepository.all()).toHaveLength(0);
    expect(harness.publish).not.toHaveBeenCalled();
  });

  it('returns DUPLICATE for the same callback without repeating side effects', async () => {
    const harness = createHarness();

    await harness.service.handle(signedRequest(successPayload));
    const duplicate = await harness.service.handle(
      signedRequest(successPayload),
    );

    expect(duplicate.disposition).toBe('DUPLICATE');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(1);
    expect(harness.callbackRepository.all()).toHaveLength(1);
    expect(harness.publish).toHaveBeenCalledTimes(1);
  });

  it('records a conflicting final-state callback without mutating the payment', async () => {
    const harness = createHarness();

    await harness.service.handle(signedRequest(successPayload));
    const conflict = await harness.service.handle(
      signedRequest({ ...successPayload, status: 'FAILED' }),
    );

    expect(conflict.disposition).toBe('CONFLICT');
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('COMPLETED');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(1);
    expect(harness.publish).toHaveBeenCalledTimes(1);
    expect(
      await harness.callbackRepository.listDiscrepancies(
        successPayload.paylinkReference,
      ),
    ).toEqual([
      expect.objectContaining({ reason: 'CONFLICTING_CALLBACK' }),
    ]);
  });

  it('detects a conflict against an already-final payment with no callback row', async () => {
    const harness = createHarness('COMPLETED');

    const conflict = await harness.service.handle(
      signedRequest({ ...successPayload, status: 'FAILED' }),
    );

    expect(conflict.disposition).toBe('CONFLICT');
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('COMPLETED');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(0);
    expect(
      await harness.callbackRepository.listDiscrepancies(),
    ).toHaveLength(1);
  });
});
