import { BillerHttpClient } from '../../shared/http/biller-http.client';
import {
  BillerHttpClientPort,
  BillerHttpError,
  BillerHttpFetch,
} from '../../shared/http/biller-http.types';
import { signHmacSha256 } from '../../shared/signing/hmac-signature';
import {
  businessErrorResponse,
  ELECTROCO_BASE_URL,
  ELECTROCO_HMAC_SECRET,
  ELECTROCO_NOW,
  ELECTROCO_PAYLINK_REFERENCE,
  inquiryRequest,
  inquirySuccessResponse,
  paymentRequest,
  paymentSuccessResponse,
  statusResponses,
} from '../../testing/fixtures/electroco.fixtures';
import { FakeBillerHttpClient } from '../../testing/fakes/fake-biller-http.client';
import { ElectroCoAdapter } from './electroco.adapter';

function createAdapter(http: BillerHttpClientPort): ElectroCoAdapter {
  return new ElectroCoAdapter(http, {
    baseUrl: ELECTROCO_BASE_URL,
    hmacSecret: ELECTROCO_HMAC_SECRET,
    now: () => ELECTROCO_NOW,
  });
}

function jsonResponse(body: unknown) {
  return { status: 200, headers: {}, body: JSON.stringify(body) };
}

describe('ElectroCoAdapter', () => {
  let http: FakeBillerHttpClient;

  beforeEach(() => {
    http = new FakeBillerHttpClient();
  });

  describe('inquire', () => {
    it('maps billAmountPiasters to an exact EGP bill amount', async () => {
      http.enqueue(jsonResponse(inquirySuccessResponse));

      const quote = await createAdapter(http).inquire(inquiryRequest);

      expect(quote).toMatchObject({
        billerCode: 'ELECTROCO',
        quoteId: 'QUOTE-1',
        serviceCode: 'ELECTRICITY',
        subscriberIdentifier: 'SUB-123',
        billAmount: '125.50',
        currency: 'EGP',
      });
      expect(quote.expiresAt.toISOString()).toBe(
        '2026-12-24T10:20:30.000Z',
      );
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('pay', () => {
    it('sends amountPiasters and the verbatim paylinkReference', async () => {
      http.enqueue(jsonResponse(paymentSuccessResponse));

      const result = await createAdapter(http).pay(paymentRequest);

      expect(result).toMatchObject({
        outcome: 'COMPLETED',
        billerReference: 'ELECTROCO-REF-1',
      });
      expect(JSON.parse(http.requests[0].body as string)).toEqual({
        paylinkReference: ELECTROCO_PAYLINK_REFERENCE,
        quoteId: paymentRequest.quoteId,
        subscriberIdentifier: paymentRequest.subscriberIdentifier,
        amountPiasters: 10000,
        currency: 'EGP',
      });
      expect(http.requests).toHaveLength(1);
    });

    it('maps an explicit business error code to REFUSED', async () => {
      http.enqueue(jsonResponse(businessErrorResponse));

      const result = await createAdapter(http).pay(paymentRequest);

      expect(result.outcome).toBe('FAILED');
      expect(result.outcome).not.toBe('UNKNOWN');
      expect(result.message).toContain('INVALID_METER');
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('queryStatus', () => {
    it.each([
      ['CONFIRMED', 'COMPLETED', statusResponses.confirmed],
      ['REFUSED', 'FAILED', statusResponses.refused],
      ['PENDING', 'UNKNOWN', statusResponses.pending],
    ] as const)(
      'maps a %s status response to %s',
      async (_wireStatus, expectedOutcome, response) => {
        http.enqueue(jsonResponse(response));

        const result = await createAdapter(http).queryStatus(
          ELECTROCO_PAYLINK_REFERENCE,
        );

        expect(result.outcome).toBe(expectedOutcome);
        expect(JSON.parse(http.requests[0].body as string)).toEqual({
          paylinkReference: ELECTROCO_PAYLINK_REFERENCE,
        });
        expect(http.requests).toHaveLength(1);
      },
    );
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
        const pending = createAdapter(httpClient).pay(paymentRequest);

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

    it.each([
      ['HTTP 401', new BillerHttpError('HTTP', 'unauthorized', 401)],
      ['HTTP 403', new BillerHttpError('HTTP', 'forbidden', 403)],
      ['HTTP 500', new BillerHttpError('HTTP', 'server error', 500)],
      ['HTTP 503', new BillerHttpError('HTTP', 'unavailable', 503)],
    ])('maps %s to INDETERMINATE', async (_label, error) => {
      http.enqueue(error);

      const result = await createAdapter(http).pay(paymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

    it('maps malformed JSON to INDETERMINATE', async () => {
      http.enqueue({ status: 200, headers: {}, body: '{"status":' });

      const result = await createAdapter(http).pay(paymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

    it.each([
      { status: 'CONFIRMED' },
      {},
      { billerReference: 'REF-1' },
    ])(
      'maps a response with missing required fields %p to INDETERMINATE',
      async (response) => {
        http.enqueue(jsonResponse(response));

        const result = await createAdapter(http).pay(paymentRequest);

        expect(result.outcome).toBe('UNKNOWN');
        expect(result.message).toMatch(/^INDETERMINATE/);
        expect(http.requests).toHaveLength(1);
      },
    );
  });

  it('signs timestamp.method.path.body with HMAC-SHA256', async () => {
    http.enqueue(jsonResponse(inquirySuccessResponse));

    await createAdapter(http).inquire(inquiryRequest);

    const request = http.requests[0];
    const timestamp = request.headers?.['X-ElectroCo-Timestamp'];
    const signature = request.headers?.['X-ElectroCo-Signature'];

    expect(request.method).toBe('POST');
    expect(timestamp).toBeDefined();
    expect(signature).toBeDefined();

    const path = new URL(request.url).pathname;
    const canonical = `${timestamp}.${request.method}.${path}.${request.body}`;

    expect(signature).toBe(
      signHmacSha256(canonical, ELECTROCO_HMAC_SECRET),
    );
  });

  it('performs exactly one outbound HTTP call per adapter invocation', async () => {
    const adapter = createAdapter(http);

    http.enqueue(jsonResponse(inquirySuccessResponse));
    await adapter.inquire(inquiryRequest);

    http.enqueue(jsonResponse(paymentSuccessResponse));
    await adapter.pay(paymentRequest);

    http.enqueue(jsonResponse(statusResponses.confirmed));
    await adapter.queryStatus(ELECTROCO_PAYLINK_REFERENCE);

    expect(http.requests).toHaveLength(3);
  });
});
