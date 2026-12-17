import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  BillerAdapter,
  BillerAdapterNotFoundError,
  BillerCode,
  DuplicateBillerAdapterError,
} from '../contracts';
import { BILLER_ADAPTERS } from '../config';

/**
 * Keeps exactly one adapter per biller code and resolves adapters for the
 * facade. Registration order is preserved for diagnostics.
 */
@Injectable()
export class BillerAdapterRegistry {
  private readonly adaptersByCode = new Map<BillerCode, BillerAdapter>();

  constructor(
    @Optional()
    @Inject(BILLER_ADAPTERS)
    adapters: readonly BillerAdapter[] = [],
  ) {
    for (const adapter of adapters) {
      this.register(adapter);
    }
  }

  register(adapter: BillerAdapter): void {
    if (this.adaptersByCode.has(adapter.billerCode)) {
      throw new DuplicateBillerAdapterError(adapter.billerCode);
    }
    this.adaptersByCode.set(adapter.billerCode, adapter);
  }

  has(billerCode: BillerCode): boolean {
    return this.adaptersByCode.has(billerCode);
  }

  get(billerCode: BillerCode): BillerAdapter {
    const adapter = this.adaptersByCode.get(billerCode);
    if (!adapter) {
      throw new BillerAdapterNotFoundError(billerCode);
    }
    return adapter;
  }

  list(): readonly BillerAdapter[] {
    return [...this.adaptersByCode.values()];
  }
}
