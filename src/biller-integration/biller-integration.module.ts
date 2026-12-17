import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { BillerAdapter } from './contracts';
import {
  BILLER_ADAPTERS,
  BILLER_HTTP_CLIENT,
  BILLER_INTEGRATION_OPTIONS,
  BillerIntegrationOptions,
  createBillerIntegrationOptions,
} from './config';
import { BillerFacade } from './facade/biller.facade';
import { AquaCoAdapter } from './providers/aquaco/aquaco.adapter';
import { ElectroCoAdapter } from './providers/electroco/electroco.adapter';
import { NetCoBatchAdapter } from './providers/netco/netco-batch.adapter';
import { isNetCoBatchEnabled } from './providers/netco/netco.contract';
import { TopUpNetAdapter } from './providers/topupnet/topupnet.adapter';
import { BillerAdapterRegistry } from './registry/biller-adapter.registry';
import { BillerHttpClient } from './shared/http/biller-http.client';
import { BillerHttpClientPort } from './shared/http/biller-http.types';

/**
 * Biller isolation boundary. Adding or changing a biller should only require
 * a new adapter plus configuration passed to `forRoot`.
 */
@Module({})
export class BillerIntegrationModule {
  static forRoot(options: BillerIntegrationOptions = {}): DynamicModule {
    const config = createBillerIntegrationOptions(options);
    const netcoEnabled = isNetCoBatchEnabled();

    const adapterTokens: Array<Type<BillerAdapter>> = [
      ElectroCoAdapter,
      AquaCoAdapter,
      TopUpNetAdapter,
    ];

    const adapterProviders: Provider[] = [
      {
        provide: ElectroCoAdapter,
        useFactory: (http: BillerHttpClientPort) =>
          new ElectroCoAdapter(
            http,
            config.electroco ?? { baseUrl: '', hmacSecret: '' },
          ),
        inject: [BILLER_HTTP_CLIENT],
      },
      {
        provide: AquaCoAdapter,
        useFactory: (http: BillerHttpClientPort) =>
          new AquaCoAdapter(http, config.aquaco ?? { baseUrl: '' }),
        inject: [BILLER_HTTP_CLIENT],
      },
      {
        provide: TopUpNetAdapter,
        useFactory: (http: BillerHttpClientPort) =>
          new TopUpNetAdapter(http, config.topupnet ?? { baseUrl: '' }),
        inject: [BILLER_HTTP_CLIENT],
      },
    ];

    if (netcoEnabled) {
      adapterTokens.push(NetCoBatchAdapter);
      adapterProviders.push({
        provide: NetCoBatchAdapter,
        useFactory: () => new NetCoBatchAdapter(config.netco ?? {}),
      });
    }

    return {
      module: BillerIntegrationModule,
      providers: [
        {
          provide: BILLER_INTEGRATION_OPTIONS,
          useValue: config,
        },
        {
          provide: BILLER_HTTP_CLIENT,
          useValue:
            config.httpClient ??
            new BillerHttpClient({
              defaultTimeoutMs: config.requestTimeoutMs,
            }),
        },
        BillerAdapterRegistry,
        BillerFacade,
        ...adapterProviders,
        {
          provide: BILLER_ADAPTERS,
          useFactory: (...adapters: BillerAdapter[]) => [
            ...adapters,
            ...(config.adapters ?? []),
          ],
          inject: adapterTokens,
        },
      ],
      exports: [
        BillerAdapterRegistry,
        BillerFacade,
        ...adapterTokens,
      ],
    };
  }
}
