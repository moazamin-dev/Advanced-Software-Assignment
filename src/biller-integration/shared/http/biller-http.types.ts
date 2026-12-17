/** Shared HTTP boundary types for talking to external billers. */

export type BillerHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface BillerHttpRequest {
  readonly url: string;
  readonly method?: BillerHttpMethod;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /** Per-call timeout; falls back to the client default (10 s). */
  readonly timeoutMs?: number;
}

export interface BillerHttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export type BillerHttpErrorKind = 'HTTP' | 'TRANSPORT' | 'TIMEOUT';

/** Structured failure at the biller HTTP boundary. */
export class BillerHttpError extends Error {
  constructor(
    readonly kind: BillerHttpErrorKind,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Minimal fetch shape so tests can script transport behavior. */
export interface BillerHttpFetchInit {
  readonly method: BillerHttpMethod;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

export interface BillerHttpFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: {
    entries(): Iterable<[string, string]>;
  };
  text(): Promise<string>;
}

export type BillerHttpFetch = (
  url: string,
  init: BillerHttpFetchInit,
) => Promise<BillerHttpFetchResponse>;

/** Port consumed by biller adapters; faked in tests. */
export interface BillerHttpClientPort {
  request(request: BillerHttpRequest): Promise<BillerHttpResponse>;
}
