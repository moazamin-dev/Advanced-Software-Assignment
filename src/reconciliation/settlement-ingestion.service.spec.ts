import { PaymentRecord } from '../payments/payment.contract';
import { InMemoryPaymentRepository } from '../payments/testing/in-memory-payment.repository';
import { SettlementIngestionService } from './settlement-ingestion.service';
import { InMemorySettlementFileRepository } from './testing/in-memory-settlement-file.repository';
import {
  settlementBillerCode,
  settlementBusinessDate,
  validSettlementCsv,
} from './testing/settlement.fixtures';

const NOW = new Date('2026-12-17T10:20:30.000Z');

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-1',
    billerCode: 'NETCO',
    customerId: 'customer-1',
    state: 'UNKNOWN',
    principalAmount: '100.00',
    serviceFee: '2.00',
    totalAmount: '102.00',
    commissionAmount: '0.80',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

function createHarness() {
  const settlementRepository = new InMemorySettlementFileRepository();
  const paymentRepository = new InMemoryPaymentRepository([payment()]);
  const service = new SettlementIngestionService(
    settlementRepository,
    () => NOW,
  );

  return { settlementRepository, paymentRepository, service };
}

const input = {
  billerCode: settlementBillerCode,
  businessDate: settlementBusinessDate,
  content: validSettlementCsv,
};

describe('SettlementIngestionService', () => {
  it('records per-biller metadata for a received file', async () => {
    const harness = createHarness();

    const result = await harness.service.ingest(input);

    expect(result.duplicateFile).toBe(false);
    expect(result.file).toMatchObject({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      status: 'RECEIVED',
      lineCount: 2,
      malformedLineCount: 0,
      receivedAt: NOW,
    });
    expect(result.file.fileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await harness.settlementRepository.listByBiller('NETCO')).toHaveLength(
      1,
    );
  });

  it('detects a duplicate file idempotently by deterministic hash', async () => {
    const harness = createHarness();

    const first = await harness.service.ingest(input);
    const second = await harness.service.ingest(input);

    expect(first.duplicateFile).toBe(false);
    expect(second.duplicateFile).toBe(true);
    expect(second.file.fileHash).toBe(first.file.fileHash);
    expect(await harness.settlementRepository.listByBiller('NETCO')).toHaveLength(
      1,
    );
  });

  it('marks an invalid file without inferring non-receipt', async () => {
    const harness = createHarness();

    const result = await harness.service.ingest({
      ...input,
      content: 'not,a,settlement,file',
    });

    expect(result.file.status).toBe('INVALID');
    expect(result.file.errors.length).toBeGreaterThan(0);
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('UNKNOWN');
  });

  it('marks a missing file as invalid and keeps payments untouched', async () => {
    const harness = createHarness();

    const result = await harness.service.ingest({
      billerCode: settlementBillerCode,
      businessDate: settlementBusinessDate,
    });

    expect(result.file.status).toBe('INVALID');
    expect(result.file.errors).toContainEqual(
      expect.stringMatching(/not received/i),
    );
    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('UNKNOWN');
  });

  it('performs zero payment state mutations during ingestion', async () => {
    const harness = createHarness();

    await harness.service.ingest(input);
    await harness.service.ingest({ ...input, content: '' });

    expect(
      (await harness.paymentRepository.findById('payment-1'))?.state,
    ).toBe('UNKNOWN');
    expect(
      await harness.paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(0);
  });
});
