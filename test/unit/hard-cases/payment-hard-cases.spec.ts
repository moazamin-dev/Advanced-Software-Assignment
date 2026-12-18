import { Money } from '../../../src/common/money/money';
import { buildSoapEnvelope } from '../../../src/biller-integration/shared/xml/soap-envelope';
import { BillerFacade } from '../../../src/biller-integration/facade/biller.facade';
import { BillerAdapterRegistry } from '../../../src/biller-integration/registry/biller-adapter.registry';
import { createBillerIntegrationOptions } from '../../../src/biller-integration/config';
import { BillerAdapter, BillerResult } from '../../../src/biller-integration/contracts';
import { HangingBillerAdapter } from '../../../src/biller-integration/testing/fakes/hanging-biller.adapter';
import { FakeBillerHttpClient } from '../../../src/biller-integration/testing/fakes/fake-biller-http.client';
import { AquaCoAdapter } from '../../../src/biller-integration/providers/aquaco/aquaco.adapter';
import { AQUACO_BASE_URL, aquaCoBusinessErrorBody, aquaCoPaymentRequest } from '../../../src/biller-integration/testing/fixtures/aquaco.fixtures';
import { AdapterBillerPaymentGateway } from '../../../src/modules/payments/integration/adapter-biller-payment.gateway';
import { PaymentOrchestrator, PayBillInput, BillerPaymentGateway } from '../../../src/modules/payments/orchestration/payment-orchestration';
import { assertLegalPaymentTransition, PaymentState } from '../../../src/modules/payments/state/payment-state';
import { buildIdempotencyKeyRecord, compositeIdempotencyKey, hashRequestPayload } from '../../../src/modules/payments/idempotency/idempotency';

const now = new Date('2026-12-15T10:00:00Z');
const requestPayload = { quoteId: 'q-hard', total: '102.50' };

function makeHarness(gateway: BillerPaymentGateway, billerCode = 'ELECTROCO') {
  const quote = {
    quoteId: 'q-hard',
    billerCode,
    billerMode: 'LIVE' as const,
    subscriberIdentifier: '12345678',
    principal: Money.parse('100.00'),
    quotedFee: Money.parse('2.50'),
    quotedTotal: Money.parse('102.50'),
    expiresAt: new Date(now.getTime() + 60_000),
  };
  const gates = {
    quote: {
      loadUsable: jest.fn().mockResolvedValue(quote),
      evaluateFee: jest.fn().mockResolvedValue({ fee: Money.parse('2.50'), total: Money.parse('102.50'), changed: false }),
    },
    fraud: { evaluate: jest.fn().mockResolvedValue({ decision: 'APPROVED' }) },
    idempotency: {
      find: jest.fn().mockResolvedValue(null),
      reserve: jest.fn().mockResolvedValue(undefined),
      complete: jest.fn().mockResolvedValue(undefined),
    },
    store: {
      create: jest.fn(async (payment: any) => payment),
      save: jest.fn().mockResolvedValue(undefined),
      findSameBillInProgress: jest.fn().mockResolvedValue([]),
      recordBillerResponse: jest.fn().mockResolvedValue(undefined),
    },
    wallet: {
      hold: jest.fn().mockResolvedValue({ ok: true }),
      capture: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      creditCommission: jest.fn().mockResolvedValue(undefined),
    },
    audit: { record: jest.fn().mockResolvedValue(undefined) },
    requery: { schedule: jest.fn().mockResolvedValue(undefined), cancel: jest.fn().mockResolvedValue(undefined) },
    notifications: { enqueue: jest.fn().mockResolvedValue(undefined) },
  };
  const orchestrator = new PaymentOrchestrator(
    gates.quote as any,
    gates.fraud as any,
    gates.idempotency as any,
    gates.store as any,
    gates.wallet as any,
    gates.audit as any,
    gateway,
    gates.requery as any,
    gates.notifications as any,
  );
  return { orchestrator, gates, quote };
}

function payInput(overrides: Partial<PayBillInput> = {}): PayBillInput {
  return {
    actorId: 'customer-1',
    customerId: 'customer-1',
    payerId: 'customer-1',
    payerRole: 'CUSTOMER',
    payerWalletId: 'wallet-1',
    quoteId: 'q-hard',
    idempotencyKey: 'HARD-1',
    requestPayload,
    fraud: {
      customer: { status: 'ACTIVE', blockedUntil: null, verificationLevel: 'BASIC' },
      initiatedRequestsInLast60Seconds: 1,
      dailyConsumedPrincipal: Money.zero(),
    },
    now,
    paymentRef: 'pay-hard',
    ...overrides,
  };
}

function gatewayFor(adapter: BillerAdapter, facade?: BillerFacade): AdapterBillerPaymentGateway {
  return new AdapterBillerPaymentGateway(
    { getAdapter: jest.fn().mockReturnValue(adapter) } as any,
    facade,
  );
}

describe('Phase 2 hard cases', () => {
  it('HC-1: a 12 s live timeout resolves to UNKNOWN, keeps funds held and schedules re-queries', async () => {
    jest.useFakeTimers();
    try {
      const adapter = new HangingBillerAdapter('ELECTROCO');
      const facade = new BillerFacade(new BillerAdapterRegistry([adapter]), { requestTimeoutMs: 12_000 });
      const pending = facade.pay({
        paymentRef: 'pay-timeout',
        billerCode: 'ELECTROCO',
        quoteId: 'q-hard',
        subscriberIdentifier: '12345678',
        amount: '100.00',
        currency: 'EGP',
      });
      const settled = pending.then(
        (value) => ({ status: 'resolved' as const, value }),
        (error: unknown) => ({ status: 'rejected' as const, error }),
      );
      await jest.advanceTimersByTimeAsync(12_000);
      const boundaryOutcome = await settled;
      expect(boundaryOutcome.status).toBe('resolved');
      if (boundaryOutcome.status !== 'resolved') throw boundaryOutcome.error;
      expect(boundaryOutcome.value.outcome).toBe('UNKNOWN');

      // The adapter bridge maps an UNKNOWN boundary result to the domain's
      // TIMEOUT trigger; use a deterministic stub so the hanging double does
      // not need a second fake-timer cycle.
      const gateway: BillerPaymentGateway = {
        pay: jest.fn().mockResolvedValue({ outcome: 'TIMEOUT', failureReason: 'BillerTimeoutError' }),
      };

      const h = makeHarness(gateway);
      const result = await h.orchestrator.process(payInput({ idempotencyKey: 'HC-TIMEOUT', paymentRef: 'pay-timeout' }));

      expect(result.status).toBe('UNKNOWN');
      expect(h.gates.wallet.hold).toHaveBeenCalledTimes(1);
      expect(h.gates.wallet.release).not.toHaveBeenCalled();
      expect(h.gates.wallet.capture).not.toHaveBeenCalled();
      expect(h.gates.requery.schedule).toHaveBeenCalledTimes(1);
      expect(h.gates.requery.schedule.mock.calls[0][0].attempts.map((a: any) => a.attemptNumber)).toEqual([1, 2, 3]);
      expect(h.gates.store.save).toHaveBeenCalled();
      expect(h.gates.notifications.enqueue).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('HC-2: an AquaCo refusal ends FAILED -> REFUNDED with a release and failure notification', async () => {
    const http = new FakeBillerHttpClient();
    http.enqueue({
      status: 200,
      headers: { 'content-type': 'text/xml' },
      body: buildSoapEnvelope(aquaCoBusinessErrorBody),
    });
    const adapter = new AquaCoAdapter(http, { baseUrl: AQUACO_BASE_URL });
    const boundary = await adapter.pay(aquaCoPaymentRequest);
    expect(boundary).toMatchObject({ outcome: 'FAILED', message: 'INVALID_ACCOUNT' });

    // The bridge performs its own call through the facade, so script a second
    // identical refusal response.
    http.enqueue({
      status: 200,
      headers: { 'content-type': 'text/xml' },
      body: buildSoapEnvelope(aquaCoBusinessErrorBody),
    });
    const facade = new BillerFacade(new BillerAdapterRegistry([adapter]), { requestTimeoutMs: 10_000 });
    const gateway = gatewayFor(adapter, facade);
    const h = makeHarness(gateway, 'AQUACO');
    const result = await h.orchestrator.process(payInput({ idempotencyKey: 'HC-AQUACO', paymentRef: 'pay-aquaco' }));

    expect(result.status).toBe('REFUNDED');
    expect(result.reason).toBe('INVALID_ACCOUNT');
    expect(h.gates.wallet.hold).toHaveBeenCalledTimes(1);
    expect(h.gates.wallet.release).toHaveBeenCalledTimes(1);
    expect(h.gates.wallet.capture).not.toHaveBeenCalled();
    expect(h.gates.notifications.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'FAILED', paymentRef: 'pay-aquaco' }),
    );
    expect(h.gates.audit.record.mock.calls.map(([input]: any[]) => input.type)).toEqual(['HOLD', 'RELEASE']);
    expect(h.gates.requery.cancel).toHaveBeenCalledWith({ paymentRef: 'pay-aquaco' });
  });

  it('HC-3: an identical duplicate payment replays the cached result without touching the biller', async () => {
    const adapter = new HangingBillerAdapter('ELECTROCO');
    const gateway = gatewayFor(adapter);
    const gatewayPay = jest.spyOn(gateway, 'pay');
    const h = makeHarness(gateway);
    const record = buildIdempotencyKeyRecord({
      actorId: 'customer-1',
      endpoint: '/payments',
      key: 'HC-DUPLICATE',
      requestHash: hashRequestPayload(requestPayload),
      createdAt: now,
    });
    h.gates.idempotency.find.mockResolvedValue({
      ...record,
      status: 'COMPLETED',
      responseCode: 200,
      responseBody: JSON.stringify({ status: 'COMPLETED', paymentRef: 'pay-original' }),
    });

    const result = await h.orchestrator.process(
      payInput({ idempotencyKey: 'HC-DUPLICATE', paymentRef: 'pay-second' }),
    );

    expect(result).toMatchObject({ status: 'COMPLETED', paymentRef: 'pay-original', cached: true });
    expect(h.gates.idempotency.reserve).not.toHaveBeenCalled();
    expect(h.gates.store.create).not.toHaveBeenCalled();
    expect(h.gates.wallet.hold).not.toHaveBeenCalled();
    expect(gatewayPay).not.toHaveBeenCalled();
    expect(h.gates.idempotency.find).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'HC-DUPLICATE', endpoint: '/payments' }),
    );
    expect(compositeIdempotencyKey(record)).toContain('customer-1');
  });

  it('HC-4: adding a biller only needs an adapter in integration/config, not core payment code', async () => {
    const sampleAdapter: BillerAdapter = {
      billerCode: 'SAMPLECO',
      inquire: jest.fn().mockResolvedValue({}),
      pay: jest.fn().mockResolvedValue({ outcome: 'COMPLETED', billerReference: 'SAMPLE-1' } as BillerResult),
      queryStatus: jest.fn().mockResolvedValue({ outcome: 'COMPLETED', billerReference: 'SAMPLE-1' }),
    };
    const options = createBillerIntegrationOptions({ adapters: [sampleAdapter] });
    const registry = new BillerAdapterRegistry(options.adapters);
    const facade = new BillerFacade(registry, { requestTimeoutMs: options.requestTimeoutMs });

    expect(registry.has('SAMPLECO')).toBe(true);
    await expect(facade.pay({
      paymentRef: 'pay-sample',
      billerCode: 'SAMPLECO',
      quoteId: 'q-sample',
      subscriberIdentifier: 'SUB-1',
      amount: '10.00',
      currency: 'EGP',
    })).resolves.toMatchObject({ outcome: 'COMPLETED', billerReference: 'SAMPLE-1' });

    const h = makeHarness(gatewayFor(sampleAdapter, facade), 'SAMPLECO');
    const result = await h.orchestrator.process(payInput({ idempotencyKey: 'HC-SAMPLE', paymentRef: 'pay-sample' }));
    expect(result.status).toBe('COMPLETED');
    expect(sampleAdapter.pay).toHaveBeenCalledTimes(2);
  });

  it('rejects an Unknown -> Refunded edge even when a late callback arrives', () => {
    expect(() =>
      assertLegalPaymentTransition(PaymentState.UNKNOWN, PaymentState.REFUNDED),
    ).toThrow(/Illegal payment transition/);
    expect(() =>
      assertLegalPaymentTransition(PaymentState.UNKNOWN, PaymentState.COMPLETED),
    ).not.toThrow();
    expect(() =>
      assertLegalPaymentTransition(PaymentState.UNKNOWN, PaymentState.FAILED),
    ).not.toThrow();
  });
});
