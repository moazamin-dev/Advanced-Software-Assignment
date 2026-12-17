import { BillerAdapter } from '../contracts';
import { AquaCoClientOptions } from '../providers/aquaco/aquaco.soap.client';
import { ElectroCoClientOptions } from '../providers/electroco/electroco.client';
import { NetCoBatchAdapterOptions } from '../providers/netco/netco-batch.adapter';
import { TopUpNetClientOptions } from '../providers/topupnet/topupnet.client';
import { BillerHttpClientPort } from '../shared/http/biller-http.types';

/** Injection token for the adapters exposed to the biller integration module. */
export const BILLER_ADAPTERS = Symbol('BILLER_ADAPTERS');

/** Injection token for the biller integration runtime options. */
export const BILLER_INTEGRATION_OPTIONS = Symbol('BILLER_INTEGRATION_OPTIONS');

/** Injection token for the shared biller HTTP client. */
export const BILLER_HTTP_CLIENT = Symbol('BILLER_HTTP_CLIENT');

/**
 * Fixed live-biller timeout. Core rules keep this at 10 s in production;
 * tests may construct the facade with a shorter value.
 */
export const DEFAULT_BILLER_REQUEST_TIMEOUT_MS = 10_000;

/** Options consumed by {@link BillerFacade}. */
export interface BillerFacadeOptions {
  readonly requestTimeoutMs: number;
}

/** Options used to configure the biller integration module. */
export interface BillerIntegrationOptions {
  readonly requestTimeoutMs?: number;
  readonly httpClient?: BillerHttpClientPort;
  readonly electroco?: ElectroCoClientOptions;
  readonly aquaco?: AquaCoClientOptions;
  readonly topupnet?: TopUpNetClientOptions;
  readonly netco?: NetCoBatchAdapterOptions;
  /** Extra adapters appended after the built-in providers. */
  readonly adapters?: readonly BillerAdapter[];
}

export type ResolvedBillerIntegrationOptions = Omit<
  BillerIntegrationOptions,
  'requestTimeoutMs'
> & {
  readonly requestTimeoutMs: number;
};

export const DEFAULT_BILLER_INTEGRATION_OPTIONS: ResolvedBillerIntegrationOptions =
  {
    requestTimeoutMs: DEFAULT_BILLER_REQUEST_TIMEOUT_MS,
    adapters: [],
  };

/** Fills in defaults so callers only provide what they want to override. */
export function createBillerIntegrationOptions(
  options: BillerIntegrationOptions = {},
): ResolvedBillerIntegrationOptions {
  return {
    ...options,
    requestTimeoutMs:
      options.requestTimeoutMs ??
      DEFAULT_BILLER_INTEGRATION_OPTIONS.requestTimeoutMs,
    adapters: options.adapters ?? DEFAULT_BILLER_INTEGRATION_OPTIONS.adapters,
  };
}
