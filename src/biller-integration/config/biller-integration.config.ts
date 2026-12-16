import { BillerAdapter } from '../contracts';

/** Injection token for the adapters exposed to the biller integration module. */
export const BILLER_ADAPTERS = Symbol('BILLER_ADAPTERS');

/** Injection token for the biller integration runtime options. */
export const BILLER_INTEGRATION_OPTIONS = Symbol('BILLER_INTEGRATION_OPTIONS');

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
export interface BillerIntegrationOptions extends BillerFacadeOptions {
  readonly adapters?: readonly BillerAdapter[];
}

export const DEFAULT_BILLER_INTEGRATION_OPTIONS: BillerIntegrationOptions = {
  requestTimeoutMs: DEFAULT_BILLER_REQUEST_TIMEOUT_MS,
  adapters: [],
};

/** Fills in defaults so callers only provide what they want to override. */
export function createBillerIntegrationOptions(
  options: Partial<BillerIntegrationOptions> = {},
): BillerIntegrationOptions {
  return {
    requestTimeoutMs:
      options.requestTimeoutMs ??
      DEFAULT_BILLER_INTEGRATION_OPTIONS.requestTimeoutMs,
    adapters: options.adapters ?? DEFAULT_BILLER_INTEGRATION_OPTIONS.adapters,
  };
}
