import { BillerAdapter } from './biller-adapter.interface';
import {
  BillerUnavailableError,
  createAquaCoStubAdapter,
  createElectroCoStubAdapter,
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
    if (!adapter) {
      throw new BillerUnavailableError(billerCode);
    }
    return adapter;
  }
}
