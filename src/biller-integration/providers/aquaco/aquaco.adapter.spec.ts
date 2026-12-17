import { BillerHttpClient } from '../../shared/http/biller-http.client';
import {
  BillerHttpClientPort,
  BillerHttpFetch,
} from '../../shared/http/biller-http.types';
import { buildSoapEnvelope } from '../../shared/xml/soap-envelope';
import {
  AQUACO_BASE_URL,
  AQUACO_PAYLINK_REFERENCE,
  aquaCoBusinessErrorBody,
  aquaCoFaultBody,
  aquaCoInquiryRequest,
  aquaCoInquirySuccessBody,
  aquaCoPaymentRequest,
  aquaCoPaymentSuccessBody,
  aquaCoStatusResponses,
} from '../../testing/fixtures/aquaco.fixtures';
import { FakeBillerHttpClient } from '../../testing/fakes/fake-biller-http.client';
import { AquaCoAdapter } from './aquaco.adapter';

function createAdapter(http: BillerHttpClientPort): AquaCoAdapter {
  return new AquaCoAdapter(http, { baseUrl: AQUACO_BASE_URL });
}

function soapResponse(body: string) {
  return { status: 200, headers: {}, body: buildSoapEnvelope(body) };
}

describe('AquaCoAdapter', () => {
  let http: FakeBillerHttpClient;

  beforeEach(() => {
    http = new FakeBillerHttpClient();
  });

  describe('inquire', () => {
    it('maps billAmountPiasters to an exact EGP bill amount', async () => {
      http.enqueue(soapResponse(aquaCoInquirySuccessBody));

      const quote = await createAdapter(http).inquire(aquaCoInquiryRequest);

      expect(quote).toMatchObject({
        billerCode: 'AQUACO',
        quoteId: 'QUOTE-A-1',
        serviceCode: 'WATER',
        subscriberIdentifier: 'SUB-456',
        billAmount: '340.00',
        currency: 'EGP',
      });
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('pay', () => {
    it('sends amountPiasters and the stable paylinkReference', async () => {
      http.enqueue(soapResponse(aquaCoPaymentSuccessBody));

      const result = await createAdapter(http).pay(aquaCoPaymentRequest);

      expect(result).toMatchObject({
        outcome: 'COMPLETED',
        billerReference: 'AQUACO-REF-1',
      });
      const body = http.requests[0].body as string;
      expect(body).toContain(
        `<paylinkReference>${AQUACO_PAYLINK_REFERENCE}</paylinkReference>`,
      );
      expect(body).toContain('<amountPiasters>10000</amountPiasters>');
      expect(http.requests).toHaveLength(1);
    });

    it('maps an explicit business error code to REFUSED', async () => {
      http.enqueue(soapResponse(aquaCoBusinessErrorBody));

      const result = await createAdapter(http).pay(aquaCoPaymentRequest);

      expect(result.outcome).toBe('FAILED');
      expect(result.outcome).not.toBe('UNKNOWN');
      expect(result.message).toContain('INVALID_ACCOUNT');
      expect(http.requests).toHaveLength(1);
    });
  });

  describe('queryStatus', () => {
    it.each([
      ['CONFIRMED', 'COMPLETED', aquaCoStatusResponses.confirmed],
      ['REFUSED', 'FAILED', aquaCoStatusResponses.refused],
      ['PENDING', 'UNKNOWN', aquaCoStatusResponses.pending],
    ] as const)(
      'maps a %s status response to %s',
      async (_wireStatus, expectedOutcome, body) => {
        http.enqueue(soapResponse(body));

        const result = await createAdapter(http).queryStatus(
          AQUACO_PAYLINK_REFERENCE,
        );

        expect(result.outcome).toBe(expectedOutcome);
        expect(http.requests[0].body).toContain(
          `<paylinkReference>${AQUACO_PAYLINK_REFERENCE}</paylinkReference>`,
        );
        expect(http.requests).toHaveLength(1);
      },
    );

    it('reuses one stable paylinkReference across payment and status', async () => {
      const adapter = createAdapter(http);

      http.enqueue(soapResponse(aquaCoPaymentSuccessBody));
      await adapter.pay(aquaCoPaymentRequest);

      http.enqueue(soapResponse(aquaCoStatusResponses.confirmed));
      await adapter.queryStatus(AQUACO_PAYLINK_REFERENCE);

      const references = http.requests.map((request) =>
        /<paylinkReference>([^<]+)<\/paylinkReference>/.exec(
          request.body as string,
        )?.[1],
      );
      expect(references).toEqual([
        AQUACO_PAYLINK_REFERENCE,
        AQUACO_PAYLINK_REFERENCE,
      ]);
    });
  });

  describe('indeterminate failures', () => {
    it('maps a SOAP fault to INDETERMINATE', async () => {
      http.enqueue(soapResponse(aquaCoFaultBody));

      const result = await createAdapter(http).pay(aquaCoPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(result.message).toContain('AquaCo unavailable');
      expect(http.requests).toHaveLength(1);
    });

    it('maps malformed XML to INDETERMINATE', async () => {
      http.enqueue({
        status: 200,
        headers: {},
        body: '<soap:Envelope><soap:Body><broken></soap:Body>',
      });

      const result = await createAdapter(http).pay(aquaCoPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

    it('maps a missing required node to INDETERMINATE', async () => {
      http.enqueue(
        soapResponse(
          '<PaymentResponse><status>CONFIRMED</status></PaymentResponse>',
        ),
      );

      const result = await createAdapter(http).pay(aquaCoPaymentRequest);

      expect(result.outcome).toBe('UNKNOWN');
      expect(result.outcome).not.toBe('FAILED');
      expect(result.message).toMatch(/^INDETERMINATE/);
      expect(http.requests).toHaveLength(1);
    });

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
        const pending = createAdapter(httpClient).pay(aquaCoPaymentRequest);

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
  });

  it('performs exactly one outbound HTTP call per adapter invocation', async () => {
    const adapter = createAdapter(http);

    http.enqueue(soapResponse(aquaCoInquirySuccessBody));
    await adapter.inquire(aquaCoInquiryRequest);

    http.enqueue(soapResponse(aquaCoPaymentSuccessBody));
    await adapter.pay(aquaCoPaymentRequest);

    http.enqueue(soapResponse(aquaCoStatusResponses.confirmed));
    await adapter.queryStatus(AQUACO_PAYLINK_REFERENCE);

    expect(http.requests).toHaveLength(3);
  });
});
