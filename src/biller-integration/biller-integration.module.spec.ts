import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { BillerAdapterNotFoundError } from './contracts';
import { BillerIntegrationModule } from './biller-integration.module';
import { BillerIntegrationOptions } from './config';
import { BillerFacade } from './facade/biller.facade';
import { BillerAdapterRegistry } from './registry/biller-adapter.registry';
import { AquaCoAdapter } from './providers/aquaco/aquaco.adapter';
import { ElectroCoAdapter } from './providers/electroco/electroco.adapter';
import { InMemoryNetCoBatchStore, NetCoBatchAdapter } from './providers/netco/netco-batch.adapter';
import { TopUpNetAdapter } from './providers/topupnet/topupnet.adapter';
import { buildSoapEnvelope } from './shared/xml/soap-envelope';
import {
  AQUACO_BASE_URL,
  aquaCoPaymentRequest,
  aquaCoPaymentSuccessBody,
} from './testing/fixtures/aquaco.fixtures';
import {
  ELECTROCO_BASE_URL,
  ELECTROCO_HMAC_SECRET,
  ELECTROCO_NOW,
  inquiryRequest,
  inquirySuccessResponse,
  paymentRequest,
} from './testing/fixtures/electroco.fixtures';
import { netCoPaymentRequest } from './testing/fixtures/netco.fixtures';
import {
  TOPUPNET_BASE_URL,
  TOPUPNET_PAYLINK_REFERENCE,
  topUpNetStatusResponses,
} from './testing/fixtures/topupnet.fixtures';
import { FakeBillerHttpClient } from './testing/fakes/fake-biller-http.client';

function jsonResponse(body: unknown) {
  return { status: 200, headers: {}, body: JSON.stringify(body) };
}

describe('BillerIntegrationModule', () => {
  const originalFlag = process.env.NETCO_BATCH_ENABLED;
  let context: INestApplicationContext | undefined;

  afterEach(async () => {
    jest.useRealTimers();
    await context?.close();
    context = undefined;
    if (originalFlag === undefined) {
      delete process.env.NETCO_BATCH_ENABLED;
    } else {
      process.env.NETCO_BATCH_ENABLED = originalFlag;
    }
  });

  async function createContext(
    netcoEnabled: boolean,
    overrides: Partial<BillerIntegrationOptions> = {},
  ): Promise<{ context: INestApplicationContext; http: FakeBillerHttpClient }> {
    process.env.NETCO_BATCH_ENABLED = netcoEnabled ? 'true' : 'false';
    const http = new FakeBillerHttpClient();

    context = await NestFactory.createApplicationContext(
      BillerIntegrationModule.forRoot({
        requestTimeoutMs: 100,
        httpClient: http,
        electroco: {
          baseUrl: ELECTROCO_BASE_URL,
          hmacSecret: ELECTROCO_HMAC_SECRET,
          now: () => ELECTROCO_NOW,
        },
        aquaco: { baseUrl: AQUACO_BASE_URL },
        topupnet: { baseUrl: TOPUPNET_BASE_URL },
        netco: {
          store: new InMemoryNetCoBatchStore(),
          now: () => ELECTROCO_NOW,
        },
        ...overrides,
      }),
      { logger: false },
    );

    return { context, http };
  }

  it('registers all four adapters when NETCO_BATCH_ENABLED is true', async () => {
    ({ context } = await createContext(true));

    expect(context.get(ElectroCoAdapter)).toBeInstanceOf(ElectroCoAdapter);
    expect(context.get(AquaCoAdapter)).toBeInstanceOf(AquaCoAdapter);
    expect(context.get(TopUpNetAdapter)).toBeInstanceOf(TopUpNetAdapter);
    expect(context.get(NetCoBatchAdapter)).toBeInstanceOf(NetCoBatchAdapter);

    expect(
      context.get(BillerAdapterRegistry).list().map((adapter) => adapter.billerCode),
    ).toEqual(['ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO']);
  });

  it('does not register NetCo when NETCO_BATCH_ENABLED is false', async () => {
    ({ context } = await createContext(false));

    const registry = context.get(BillerAdapterRegistry);

    expect(registry.has('NETCO')).toBe(false);
    expect(registry.list().map((adapter) => adapter.billerCode)).toEqual([
      'ELECTROCO',
      'AQUACO',
      'TOPUPNET',
    ]);
    expect(() => context?.get(NetCoBatchAdapter)).toThrow();
  });

  it('routes inquiry, payment, and status through the facade to each provider', async () => {
    const store = new InMemoryNetCoBatchStore();
    const created = await createContext(true, {
      netco: { store, now: () => ELECTROCO_NOW },
    });
    context = created.context;
    const http = created.http;
    const facade = context.get(BillerFacade);

    http.enqueue(jsonResponse(inquirySuccessResponse));
    const quote = await facade.inquire(inquiryRequest);
    expect(quote).toMatchObject({
      billerCode: 'ELECTROCO',
      billAmount: '125.50',
    });

    http.enqueue({
      status: 200,
      headers: {},
      body: buildSoapEnvelope(aquaCoPaymentSuccessBody),
    });
    const aquaPayment = await facade.pay(aquaCoPaymentRequest);
    expect(aquaPayment).toMatchObject({
      outcome: 'COMPLETED',
      billerReference: 'AQUACO-REF-1',
    });

    http.enqueue(jsonResponse(topUpNetStatusResponses.confirmed));
    const topUpStatus = await facade.queryStatus(
      'TOPUPNET',
      TOPUPNET_PAYLINK_REFERENCE,
    );
    expect(topUpStatus.outcome).toBe('COMPLETED');

    const netcoPayment = await facade.pay(netCoPaymentRequest);
    expect(netcoPayment).toMatchObject({
      outcome: 'UNKNOWN',
      message: 'PENDING',
    });
    expect(store.list()).toHaveLength(1);
    expect(http.requests).toHaveLength(3);
  });

  it('applies the shared live timeout to live billers but not to NetCo', async () => {
    const created = await createContext(true);
    context = created.context;
    const http = created.http;
    jest.useFakeTimers();
    http.enqueue(() => new Promise<never>(() => undefined));
    const facade = context.get(BillerFacade);

    const livePayment = facade.pay({ ...paymentRequest, billerCode: 'ELECTROCO' });
    await jest.advanceTimersByTimeAsync(100);
    const liveResult = await livePayment;

    expect(liveResult.outcome).toBe('UNKNOWN');
    expect(jest.getTimerCount()).toBe(0);

    const netcoPayment = await facade.pay(netCoPaymentRequest);
    expect(netcoPayment).toMatchObject({
      outcome: 'UNKNOWN',
      message: 'PENDING',
    });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('rejects NetCo invocation with a typed not-found error when disabled', async () => {
    ({ context } = await createContext(false));
    const facade = context.get(BillerFacade);

    await expect(facade.pay(netCoPaymentRequest)).rejects.toBeInstanceOf(
      BillerAdapterNotFoundError,
    );
    await expect(facade.queryStatus('NETCO', 'PL-1')).rejects.toBeInstanceOf(
      BillerAdapterNotFoundError,
    );
  });

  it('keeps biller services confined to mock-* Docker Compose services', () => {
    const root = join(__dirname, '../..');
    const composeFiles = readdirSync(root).filter((name) =>
      /^docker-compose.*\.ya?ml$/.test(name),
    );

    expect(composeFiles.length).toBeGreaterThan(0);
    for (const file of composeFiles) {
      const contents = readFileSync(join(root, file), 'utf8');
      const billerServices = serviceNames(contents).filter((name) =>
        /electroco|aquaco|topupnet|netco|biller-integration/i.test(name),
      );

      for (const service of billerServices) {
        expect(service).toMatch(/^mock-/);
      }
    }
  });
});

function serviceNames(contents: string): string[] {
  const services = /^services:\s*$/m.exec(contents);
  if (!services) {
    return [];
  }

  const rest = contents.slice(services.index + services[0].length);
  const block = rest.split(/^\S/m)[0] ?? rest;

  return [...block.matchAll(/^ {2}([A-Za-z0-9_.-]+):\s*$/gm)].map(
    (match) => match[1],
  );
}
