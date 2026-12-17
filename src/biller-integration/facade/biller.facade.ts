import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  BillInquiryRequest,
  BillQuote,
  BillerPaymentRequest,
  BillerResult,
  BillerTimeoutError,
} from '../contracts';
import { BillerAdapterRegistry } from '../registry/biller-adapter.registry';
import { liveTimeoutApplies } from '../shared/policy/biller-execution.policy';
import { withTimeout } from '../shared/timeout/with-timeout';
import {
  BILLER_INTEGRATION_OPTIONS,
  BillerFacadeOptions,
  DEFAULT_BILLER_REQUEST_TIMEOUT_MS,
} from '../config';

/**
 * Single entry point the payment domain uses to talk to billers. It resolves
 * the adapter per biller and isolates each call behind the configured timeout.
 *
 * A timed-out payment or status query resolves to `UNKNOWN` because no valid
 * answer arrived; funds must stay held. An inquiry has no side effects, so a
 * timeout is surfaced as an error instead.
 */
@Injectable()
export class BillerFacade {
  private readonly requestTimeoutMs: number;

  constructor(
    private readonly registry: BillerAdapterRegistry,
    @Optional()
    @Inject(BILLER_INTEGRATION_OPTIONS)
    options: BillerFacadeOptions = {
      requestTimeoutMs: DEFAULT_BILLER_REQUEST_TIMEOUT_MS,
    },
  ) {
    this.requestTimeoutMs = options.requestTimeoutMs;
  }

  inquire(request: BillInquiryRequest): Promise<BillQuote> {
    const adapter = this.registry.get(request.billerCode);
    return this.execute(request.billerCode, 'inquire', () =>
      adapter.inquire(request),
    );
  }

  async pay(request: BillerPaymentRequest): Promise<BillerResult> {
    const adapter = this.registry.get(request.billerCode);
    try {
      return await this.execute(request.billerCode, 'pay', () =>
        adapter.pay(request),
      );
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'UNKNOWN' };
      }
      throw error;
    }
  }

  async queryStatus(
    billerCode: string,
    billerReference: string,
  ): Promise<BillerResult> {
    const adapter = this.registry.get(billerCode);
    try {
      return await this.execute(billerCode, 'queryStatus', () =>
        adapter.queryStatus(billerReference),
      );
    } catch (error) {
      if (error instanceof BillerTimeoutError) {
        return { outcome: 'UNKNOWN', billerReference };
      }
      throw error;
    }
  }

  private execute<T>(
    billerCode: string,
    operation: string,
    call: () => Promise<T>,
  ): Promise<T> {
    if (!liveTimeoutApplies(billerCode)) {
      return call();
    }

    return withTimeout(call, {
      timeoutMs: this.requestTimeoutMs,
      createTimeoutError: (timeoutMs) =>
        new BillerTimeoutError(billerCode, operation, timeoutMs),
    });
  }
}
