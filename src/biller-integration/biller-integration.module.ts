import { DynamicModule, Module } from '@nestjs/common';
import {
  BILLER_ADAPTERS,
  BILLER_INTEGRATION_OPTIONS,
  BillerIntegrationOptions,
  DEFAULT_BILLER_INTEGRATION_OPTIONS,
} from './config';
import { BillerFacade } from './facade/biller.facade';
import { BillerAdapterRegistry } from './registry/biller-adapter.registry';

/**
 * Biller isolation boundary. Adding or changing a biller should only require
 * a new adapter plus configuration passed to `forRoot`.
 */
@Module({})
export class BillerIntegrationModule {
  static forRoot(
    options: BillerIntegrationOptions = DEFAULT_BILLER_INTEGRATION_OPTIONS,
  ): DynamicModule {
    return {
      module: BillerIntegrationModule,
      providers: [
        BillerAdapterRegistry,
        BillerFacade,
        {
          provide: BILLER_ADAPTERS,
          useValue: options.adapters ?? [],
        },
        {
          provide: BILLER_INTEGRATION_OPTIONS,
          useValue: options,
        },
      ],
      exports: [BillerAdapterRegistry, BillerFacade],
    };
  }
}
