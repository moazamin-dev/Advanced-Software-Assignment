import {
  liveTimeoutApplies,
  requeryApplies,
} from '../../shared/policy/biller-execution.policy';
import {
  netCoBatchEntries,
  netCoPaymentRequest,
} from '../../testing/fixtures/netco.fixtures';
import {
  InMemoryNetCoBatchStore,
  NetCoBatchAdapter,
} from './netco-batch.adapter';
import { NetCoBatchDisabledError } from './netco.contract';

describe('NetCoBatchAdapter', () => {
  const originalFlag = process.env.NETCO_BATCH_ENABLED;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.NETCO_BATCH_ENABLED;
    } else {
      process.env.NETCO_BATCH_ENABLED = originalFlag;
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('is hidden and rejects submissions when NETCO_BATCH_ENABLED is false', async () => {
    process.env.NETCO_BATCH_ENABLED = 'false';
    const store = new InMemoryNetCoBatchStore();
    const adapter = new NetCoBatchAdapter({ store });

    expect(adapter.isEnabled()).toBe(false);
    await expect(adapter.pay(netCoPaymentRequest)).rejects.toBeInstanceOf(
      NetCoBatchDisabledError,
    );
    expect(store.list()).toHaveLength(0);
  });

  it('submits to the batch as PENDING with no HTTP call, live timeout, or re-query', async () => {
    process.env.NETCO_BATCH_ENABLED = 'true';
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    jest.useFakeTimers();
    const store = new InMemoryNetCoBatchStore();
    const adapter = new NetCoBatchAdapter({
      store,
      now: () => new Date('2026-12-17T10:20:30.000Z'),
    });

    const result = await adapter.pay(netCoPaymentRequest);

    expect(result).toMatchObject({ outcome: 'UNKNOWN', message: 'PENDING' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    expect(liveTimeoutApplies('NETCO')).toBe(false);
    expect(store.list()).toHaveLength(1);
    expect(adapter.buildBatchFile()).toContain(
      'PL-2026-0000004',
    );

    const status = await adapter.queryStatus('PL-2026-0000004');

    expect(status).toMatchObject({ outcome: 'UNKNOWN', message: 'PENDING' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(requeryApplies('NETCO', 'PENDING')).toBe(false);
  });

  it('generates the daily batch file from submitted entries', () => {
    process.env.NETCO_BATCH_ENABLED = 'true';
    const store = new InMemoryNetCoBatchStore(netCoBatchEntries);
    const adapter = new NetCoBatchAdapter({ store });

    const csv = adapter.buildBatchFile();

    expect(csv).toContain('paylinkReference,quoteId');
    expect(csv).toContain('PL-2026-0000004');
    expect(csv).toContain('"SUB,790"');
  });
});
