import { BillerHttpClient } from './biller-http.client';
import { BillerHttpError, BillerHttpFetch } from './biller-http.types';

type FetchInit = Parameters<BillerHttpFetch>[1];

describe('BillerHttpClient', () => {
  it('makes exactly one outbound attempt and maps a successful response', async () => {
    const calls: Array<{ url: string; init: FetchInit }> = [];
    const fetchImpl: BillerHttpFetch = jest.fn(
      async (url: string, init: FetchInit) => {
        calls.push({ url, init });
        return new Response('{"quoteId":"Q-1"}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    );
    const client = new BillerHttpClient({
      fetch: fetchImpl,
      defaultTimeoutMs: 1_000,
    });

    const response = await client.request({
      url: 'https://biller.test/quotes',
      method: 'POST',
      headers: { 'x-signature': 'abc' },
      body: '{"meter":"M-1"}',
    });

    expect(response.status).toBe(200);
    expect(response.body).toBe('{"quoteId":"Q-1"}');
    expect(response.headers['content-type']).toBe('application/json');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://biller.test/quotes');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({ 'x-signature': 'abc' });
    expect(calls[0].init.body).toBe('{"meter":"M-1"}');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a non-2xx response to an HTTP error without retrying', async () => {
    const fetchImpl: BillerHttpFetch = jest.fn(
      async () => new Response('biller exploded', { status: 503 }),
    );
    const client = new BillerHttpClient({ fetch: fetchImpl });

    const error = await client
      .request({ url: 'https://biller.test/pay' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BillerHttpError);
    expect(error).toMatchObject({ kind: 'HTTP', status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('maps a transport rejection to a TRANSPORT error without retrying', async () => {
    const cause = new Error('socket hang up');
    const fetchImpl: BillerHttpFetch = jest.fn(async () => {
      throw cause;
    });
    const client = new BillerHttpClient({ fetch: fetchImpl });

    const error = await client
      .request({ url: 'https://biller.test/pay' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BillerHttpError);
    expect(error).toMatchObject({ kind: 'TRANSPORT' });
    expect((error as BillerHttpError).cause).toBe(cause);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  describe('with fake timers', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('aborts the per-call controller when the timeout elapses', async () => {
      const calls: Array<{ url: string; signal: AbortSignal }> = [];
      const fetchImpl: BillerHttpFetch = jest.fn(
        (url: string, init: FetchInit) => {
          calls.push({ url, signal: init.signal });
          return new Promise<Response>(() => undefined);
        },
      );
      const client = new BillerHttpClient({
        fetch: fetchImpl,
        defaultTimeoutMs: 10_000,
      });

      const result = client.request({
        url: 'https://biller.test/pay',
        timeoutMs: 25,
      });
      const assertion = expect(result).rejects.toMatchObject({
        kind: 'TIMEOUT',
      });

      await jest.advanceTimersByTimeAsync(24);
      expect(calls[0].signal.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      await assertion;

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(calls).toHaveLength(1);
      expect(calls[0].signal.aborted).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
