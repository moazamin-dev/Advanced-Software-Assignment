import { BillerAdapter } from './biller-adapter.interface';
import {
  createAquaCoStubAdapter,
  createElectroCoStubAdapter,
  createGenericStubAdapter,
  createNetCoStubAdapter,
  createTopUpNetStubAdapter,
} from './stub-biller.adapter';

export class BillerAdapterFactory {
  private readonly adapters: Map<string, BillerAdapter>;

  constructor(adapters?: BillerAdapter[]) {
    const defaults = adapters ?? [
      createElectroCoStubAdapter(),
      createAquaCoStubAdapter(),
      createTopUpNetStubAdapter(),
      createNetCoStubAdapter(),
    ];
    this.adapters = new Map(defaults.map((a) => [a.billerCode, a]));
  }

  getAdapter(billerCode: string): BillerAdapter {
    const adapter = this.adapters.get(billerCode);
    if (adapter) return adapter;
    // Catalog-added billers without a dedicated integration get the demo
    // fallback instead of a hard 503; a real deployment registers a real adapter.
    const generic = createGenericStubAdapter(billerCode);
    this.adapters.set(billerCode, generic);
    return generic;
  }
}
