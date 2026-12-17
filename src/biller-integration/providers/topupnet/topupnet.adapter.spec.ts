import { BillerHttpClient } from '../../shared/http/biller-http.client';
import {
  BillerHttpClientPort,
  BillerHttpError,
  BillerHttpFetch,
} from '../../shared/http/biller-http.types';
import {
  TOPUPNET_BASE_URL,
  TOPUPNET_PAYLINK_REFERENCE,
  topUpNetBusinessRefusalResponse,
  topUpNetInquiryAmountStringResponse,
  topUpNetInquiryRequest,
  topUpNetInquirySuccessResponse,
  topUpNetPaymentAcceptedResponse,
  topUpNetPaymentRequest,
  topUpNetStatusResponses,
} from '../../testing/fixtures/topupnet.fixtures';
import { FakeBillerHttpClient } from '../../testing/fakes/fake-biller-http.client';
import { TopUpNetAdapter } from './topupnet.adapter';

function createAdapter(http: BillerHttpClientPort): TopUpNetAdapter {
  return new TopUpNetAdapter(http, { baseUrl: TOPUPNET_BASE_URL });
}

function jsonResponse(body: unknown) {
  return { status: 200, headers: {}, body: JSON.stringify(body) };
}

describe('TopUpNetAdapter', () => {
  let http: FakeBillerHttpClient;

  beforeEach(() => {
    http = new FakeBillerHttpClient();
  });

  describe('inquire', () => {
    it('converts provider minor units to an exact EGP bill amount', async () => {
      http.enqueue(jsonResponse(topUpNetInquirySuccessResponse));

      const quote = await createAdapter(http).inquire(topUpNetInquiryRequest);

      expect(quote).toMatchObject({
        billerCode: 'TOPUPNET',
        quoteId: 'QUOTE-T-1',
        serviceCode: 'MOBILE_TOPUP',
        subscriberIdentifier: '01000000000',
        billAmount: '50.00',
        currency: 'EGP',
      });
      expect(quote.expiresAt.toISOString()).toBe(
        '2026-12-24T10:20:30.000Z',
      );
      expect(http.requests).toHaveLength(1);
    });

    it('normalizes a provider amount string to 2 dp', async () => {
      http.enqueue(jsonResponse(topUpNetInquiryAmountStringResponse));

      const quote = await createAdapter(http).inquire(topUpNetInquiryRequest);

      expect(quote.billAmount).toBe('50.00');
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('pay', () => {
    it('maps an accepted submit to PENDING with one outbound call', async () => {
      http.enqueue(jsonResponse(topUpNetPaymentAcceptedResponse));

      const result = await createAdapter(http).pay(topUpNetPaymentRequest);

      expect(result).toMatchObject({ outcome: 'UNKNOWN', message: 'PENDING' });
      expect(JSON.parse(http.requests[0].body as string)).toMatchObject({
        paylinkReference: TOPUPNET_PAYLINK_REFERENCE,
        quoteId: 'QUOTE-T-1',
        subscriberIdentifier: '01000000000',
        amountPiasters: 5000,
        currency: 'EGP',
      });
      expect(http.requests).toHaveLength(1);
    });

    it('maps an immediate business refusal to REFUSED', async () => {
      http.enqueue(jsonResponse(topUpNetBusinessRefusalResponse));

      const result = await createAdapter(http).pay(topUpNetPaymentRequest);

      expect(result.outcome).toBe('FAILED');
      expect(result.outcome).not.toBe('UNKNOWN');
      expect(result.message).toContain('INVALID_MSISDN');
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('queryStatus', () => {
    it.each([
      ['CONFIRMED', 'COMPLETED', topUpNetStatusResponses.confirmed],
      ['REFUSED', 'FAILED', topUpNetStatusResponses.refused],
      ['PENDING', 'UNKNOWN', topUpNetStatusResponses.pending],
    ] as const)(
      'maps a %s status response to %s',
      async (_wireStatus, expectedOutcome, response) => {
        http.enqueue(jsonResponse(response));

        const result = await createAdapter(http).queryStatus(
          TOPUPNET_PAYLINK_REFERENCE,
        );

        expect(result.outcome).toBe(expectedOutcome);
        expect(JSON.parse(http.requests[0].body as string)).toEqual({
          paylinkReference: TOPUPNET_PAYLINK_REFERENCE,
        });
        expect(http.requests).toHaveLength(1);
      },
    );

    it('correlates status by the stable paylinkReference when billerReference is absent', async () => {
      const adapter = createAdapter(http);

      http.enqueue(jsonResponse(topUpNetPaymentAcceptedResponse));
      await adapter.pay(topUpNetPaymentRequest);

      http.enqueue(jsonResponse(topUpNetStatusResponses.confirmed));
      const status = await adapter.queryStatus(TOPUPNET_PAYLINK_REFERENCE);

      expect(status).toMatchObject({
        outcome: 'COMPLETED',
        billerReference: 'TX-1',
      });

      const [paymentBody, statusBody] = http.requests.map(
        (request) => JSON.parse(request.body as string),
      );
      expect(paymentBody.paylinkReference).toBe(TOPUPNET_PAYLINK_REFERENCE);
      expect(statusBody.paylinkReference).toBe(
        paymentBody.paylinkReference,
      );
    });
  });

  describe('indeterminate failures', () => {
    it('maps the 10 s timeout to INDETERMINATE', async () => {
      jest.useFakeTimers();
      try {
        const requests: Array<{
          url: string;
          init: Parameters<BillerHttpFetch>[1];
        }> = [];
        const fetchImpl: BillerHttpFetch = jest.fn(
          (url: string, init: Parameters<BillerHttpFetch>[1]) => {
            requests.push({ url, init });
            return new Promise<Response>(() => undefined);
          },
        );
        const httpClient = new BillerHttpClient({
          fetch: fetchImpl,
          defaultTimeoutMs: 10_000,
        });
        const pending = createAdapter(httpClient).pay(topUpNetPaymentRequest);

        await jest.advanceTimersByTimeAsync(10_000);
        const result = await pending;

        expect(result.outcome).toBe('UNKNOWN');
        expect(result.message).toMatch(/^INDETERMINATE/);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(requests).toHaveLength(1);
        expect(requests[0].init.signal.aborted).toBe(true);
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('maps an HTTP error to INDETERMINATE', async () => {
      http.enqueue(new BillerHttpError('HTTP', 'server error', 500));

      const result = await createAdapter(http).pay(topUpNetPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.outcome).not.toBe('FAILED');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

    it('maps malformed JSON to INDETERMINATE', async () => {
      http.enqueue({ status: 200, headers: {}, body: '{"status":' });

      const result = await createAdapter(http).pay(topUpNetPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

    it.each([
      ['missing transactionId', { status: 'CONFIRMED' }],
      ['missing status', { transactionId: 'TX-1' }],
    ])('maps %s to INDETERMINATE', async (_label, response) => {
      http.enqueue(jsonResponse(response));

      const result = await createAdapter(http).pay(topUpNetPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.outcome).not.toBe('FAILED');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });
  });

  it('performs exactly one outbound HTTP call per adapter invocation', async () => {
    const adapter = createAdapter(http);

    http.enqueue(jsonResponse(topUpNetInquirySuccessResponse));
    await adapter.inquire(topUpNetInquiryRequest);

    http.enqueue(jsonResponse(topUpNetPaymentAcceptedResponse));
    await adapter.pay(topUpNetPaymentRequest);

    http.enqueue(jsonResponse(topUpNetStatusResponses.confirmed));
    await adapter.queryStatus(TOPUPNET_PAYLINK_REFERENCE);

    expect(http.requests).toHaveLength(3);
  });
});
