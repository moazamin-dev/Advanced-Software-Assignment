import { withTimeout } from '../timeout/with-timeout';
import {
  BillerHttpClientPort,
  BillerHttpError,
  BillerHttpFetch,
  BillerHttpRequest,
  BillerHttpResponse,
} from './biller-http.types';

export const DEFAULT_BILLER_HTTP_TIMEOUT_MS = 10_000;

export interface BillerHttpClientOptions {
  readonly fetch?: BillerHttpFetch;
  readonly defaultTimeoutMs?: number;
}

/**
 * Fetch-based HTTP client for biller adapters. Every call gets its own
 * AbortController and timeout; there is exactly one outbound attempt and no
 * retry loop, so a slow biller can never multiply a payment request.
 */
export class BillerHttpClient implements BillerHttpClientPort {
  private readonly fetchImpl: BillerHttpFetch;
  private readonly defaultTimeoutMs: number;

  constructor(options: BillerHttpClientOptions = {}) {
    this.fetchImpl = options.fetch ?? fetch;
    this.defaultTimeoutMs =
      options.defaultTimeoutMs ?? DEFAULT_BILLER_HTTP_TIMEOUT_MS;
  }

  async request(request: BillerHttpRequest): Promise<BillerHttpResponse> {
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;

    try {
      return await withTimeout(
        async (signal) => {
          const response = await this.fetchImpl(request.url, {
            method: request.method ?? 'GET',
            headers: request.headers,
            body: request.body,
            signal,
          });
          const body = await response.text();
          const headers = Object.fromEntries(response.headers.entries());

          if (!response.ok) {
            throw new BillerHttpError(
              'HTTP',
              `Biller HTTP request to ${request.url} failed with status ${response.status}`,
              response.status,
            );
          }

          return { status: response.status, headers, body };
        },
        {
          timeoutMs,
          createTimeoutError: () =>
            new BillerHttpError(
              'TIMEOUT',
              `Biller HTTP request to ${request.url} timed out after ${timeoutMs} ms`,
            ),
        },
      );
    } catch (error) {
      if (error instanceof BillerHttpError) {
        throw error;
      }
      throw new BillerHttpError(
        'TRANSPORT',
        `Biller HTTP transport failed for ${request.url}`,
        undefined,
        { cause: error },
      );
    }
  }
}
