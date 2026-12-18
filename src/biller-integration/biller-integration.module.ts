import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { BillerAdapter } from './contracts';
import {
  BILLER_ADAPTERS,
  BILLER_HTTP_CLIENT,
  BILLER_INTEGRATION_OPTIONS,
  BillerIntegrationOptions,
  ResolvedBillerIntegrationOptions,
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

export interface BillerIntegrationAsyncOptions {
  imports?: Array<Type<unknown> | DynamicModule | Promise<DynamicModule>>;
  inject?: any[];
  useFactory: (
    ...args: any[]
  ) => BillerIntegrationOptions | Promise<BillerIntegrationOptions>;
}

/**
 * Biller isolation boundary. Adding or changing a biller should only require
 * a new adapter plus configuration passed to `forRoot`/`forRootAsync`.
 */
@Module({})
export class BillerIntegrationModule {
  static forRoot(options: BillerIntegrationOptions = {}): DynamicModule {
    return this.build({
      provide: BILLER_INTEGRATION_OPTIONS,
      useValue: createBillerIntegrationOptions(options),
    }, options);
  }

  static forRootAsync(asyncOptions: BillerIntegrationAsyncOptions): DynamicModule {
    // registration-time hint only; runtime config still controls adapter list
    const enabledHint = isNetCoBatchEnabled();
    return this.build({
      provide: BILLER_INTEGRATION_OPTIONS,
      inject: asyncOptions.inject ?? [],
      useFactory: async (...args: unknown[]) =>
        createBillerIntegrationOptions(await asyncOptions.useFactory(...args)),
      imports: asyncOptions.imports,
    }, { netco: { enabled: enabledHint } });
  }

  private static build(
    optionsProvider: Provider & { imports?: BillerIntegrationAsyncOptions['imports'] },
    hint: BillerIntegrationOptions,
  ): DynamicModule {
    const netcoEnabled = hint.netco?.enabled ?? isNetCoBatchEnabled();
    const adapterTokens: Array<Type<BillerAdapter>> = [
      ElectroCoAdapter,
      AquaCoAdapter,
      TopUpNetAdapter,
      ...(netcoEnabled ? [NetCoBatchAdapter] : []),
    ];

    const adapterProviders: Provider[] = [
      {
        provide: ElectroCoAdapter,
        useFactory: (
          http: BillerHttpClientPort,
          config: ResolvedBillerIntegrationOptions,
        ) => new ElectroCoAdapter(http, config.electroco ?? { baseUrl: '', hmacSecret: '' }),
        inject: [BILLER_HTTP_CLIENT, BILLER_INTEGRATION_OPTIONS],
      },
      {
        provide: AquaCoAdapter,
        useFactory: (
          http: BillerHttpClientPort,
          config: ResolvedBillerIntegrationOptions,
        ) => new AquaCoAdapter(http, config.aquaco ?? { baseUrl: '' }),
        inject: [BILLER_HTTP_CLIENT, BILLER_INTEGRATION_OPTIONS],
      },
      {
        provide: TopUpNetAdapter,
        useFactory: (
          http: BillerHttpClientPort,
          config: ResolvedBillerIntegrationOptions,
        ) => new TopUpNetAdapter(http, config.topupnet ?? { baseUrl: '' }),
        inject: [BILLER_HTTP_CLIENT, BILLER_INTEGRATION_OPTIONS],
      },
      ...(netcoEnabled
        ? [{
            provide: NetCoBatchAdapter,
            useFactory: (config: ResolvedBillerIntegrationOptions) =>
              new NetCoBatchAdapter({
                ...(config.netco ?? {}),
                enabled: config.netco?.enabled ?? isNetCoBatchEnabled(),
              }),
            inject: [BILLER_INTEGRATION_OPTIONS],
          } as Provider]
        : []),
    ];

    return {
      module: BillerIntegrationModule,
      global: true,
      imports: optionsProvider.imports ?? [],
      providers: [
        optionsProvider,
        {
          provide: BILLER_HTTP_CLIENT,
          useFactory: (config: ResolvedBillerIntegrationOptions) =>
            config.httpClient ??
            new BillerHttpClient({
              defaultTimeoutMs: config.requestTimeoutMs,
            }),
          inject: [BILLER_INTEGRATION_OPTIONS],
        },
        BillerAdapterRegistry,
        BillerFacade,
        ...adapterProviders,
        {
          provide: BILLER_ADAPTERS,
          useFactory: (
            electroco: ElectroCoAdapter,
            aquaco: AquaCoAdapter,
            topupnet: TopUpNetAdapter,
            config: ResolvedBillerIntegrationOptions,
            netco?: NetCoBatchAdapter,
          ): BillerAdapter[] => {
            const enabled = config.netco?.enabled ?? isNetCoBatchEnabled();
            return [
              electroco,
              aquaco,
              topupnet,
              ...(enabled && netco ? [netco] : []),
              ...(config.adapters ?? []),
            ];
          },
          inject: netcoEnabled
            ? [ElectroCoAdapter, AquaCoAdapter, TopUpNetAdapter, BILLER_INTEGRATION_OPTIONS, NetCoBatchAdapter]
            : [ElectroCoAdapter, AquaCoAdapter, TopUpNetAdapter, BILLER_INTEGRATION_OPTIONS],
        },
      ],
      exports: [BillerAdapterRegistry, BillerFacade, ...adapterTokens],
    };
  }
}
