import { PaymentRecord } from '../payments/payment.contract';
import { SettlementFileRecord } from './settlement.contract';
import { parseSettlementFile } from './settlement-file.parser';
import { ReconciliationMatchingService } from './reconciliation.matching.service';
import { InMemoryReconciliationDiscrepancyRepository } from './testing/in-memory-reconciliation.repository';

const NOW = new Date('2026-12-17T10:20:30.000Z');
const HEADER = 'paylinkReference,billerReference,amount,currency';

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-1',
    billerCode: 'NETCO',
    customerId: 'customer-1',
    state: 'COMPLETED',
    principalAmount: '100.00',
    serviceFee: '2.00',
    totalAmount: '102.00',
    commissionAmount: '0.80',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

function settlementFile(
  overrides: Partial<SettlementFileRecord> = {},
): SettlementFileRecord {
  return {
    id: 'file-1',
    billerCode: 'NETCO',
    businessDate: '2026-12-17',
    fileHash: 'a'.repeat(64),
    status: 'RECEIVED',
    lineCount: 1,
    duplicateLineCount: 0,
    malformedLineCount: 0,
    receivedAt: NOW,
    errors: [],
    ...overrides,
  };
}

function createHarness() {
  const repository = new InMemoryReconciliationDiscrepancyRepository();
  const service = new ReconciliationMatchingService(
    repository,
    () => NOW,
  );
  return { repository, service };
}

describe('ReconciliationMatchingService', () => {
  it('matches strictly by paylinkReference and totals exact EGP amounts', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [
        HEADER,
        'PL-1,PL-2,100.00,EGP',
        'PL-2,PL-1,50.50,EGP',
      ].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [
        payment(),
        payment({ id: 'payment-2', paymentRef: 'PL-2', principalAmount: '50.50' }),
      ],
    });

    expect(result.matchedCount).toBe(2);
    expect(result.matchedTotal).toBe('150.50');
    expect(result.matchedTotalPiasters).toBe(15050);
    expect(result.discrepancies).toEqual([]);
    expect(harness.repository.all()).toEqual([]);
  });

  it('flags an amount mismatch with both amounts', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [HEADER, 'PL-1,NETCO-REF-1,99.99,EGP'].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [payment()],
    });

    expect(result.matchedCount).toBe(0);
    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        reason: 'AMOUNT_MISMATCH',
        paylinkReference: 'PL-1',
        paylinkAmount: '100.00',
        billerAmount: '99.99',
      }),
    ]);
    expect(harness.repository.all()).toHaveLength(1);
  });

  it('flags a settlement line with no PayLink payment', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [HEADER, 'PL-X,NETCO-REF-X,10.00,EGP'].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [],
    });

    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        reason: 'MISSING_IN_PAYLINK',
        paylinkReference: 'PL-X',
        billerAmount: '10.00',
      }),
    ]);
  });

  it('flags a completed payment that is absent from the file', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [HEADER, 'PL-1,NETCO-REF-1,100.00,EGP'].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [
        payment(),
        payment({
          id: 'payment-3',
          paymentRef: 'PL-3',
          principalAmount: '25.00',
        }),
      ],
    });

    expect(result.matchedCount).toBe(1);
    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        reason: 'MISSING_IN_FILE',
        paylinkReference: 'PL-3',
        paylinkAmount: '25.00',
      }),
    ]);
  });

  it('flags duplicate settlement lines without double-counting them', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [
        HEADER,
        'PL-1,NETCO-REF-1,100.00,EGP',
        'PL-1,NETCO-REF-1,100.00,EGP',
      ].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [payment()],
    });

    expect(result.matchedCount).toBe(1);
    expect(result.matchedTotal).toBe('100.00');
    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        reason: 'DUPLICATE_LINE',
        paylinkReference: 'PL-1',
      }),
    ]);
  });

  it('flags an unknown-state payment as unresolved instead of matched', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile(
      [HEADER, 'PL-1,NETCO-REF-1,100.00,EGP'].join('\r\n'),
    );

    const result = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [payment({ state: 'UNKNOWN' })],
    });

    expect(result.matchedCount).toBe(0);
    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        reason: 'UNRESOLVED_UNKNOWN',
        paylinkReference: 'PL-1',
      }),
    ]);
  });

  it('never alters Completed payments', async () => {
    const harness = createHarness();
    const completed = payment();
    const before = JSON.stringify(completed);
    const parsed = parseSettlementFile(
      [HEADER, 'PL-1,NETCO-REF-1,100.00,EGP'].join('\r\n'),
    );

    await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed,
      payments: [completed],
    });

    expect(JSON.stringify(completed)).toBe(before);
    expect(completed.state).toBe('COMPLETED');
  });

  it('does not flag missing-in-file when the settlement file is missing or invalid', async () => {
    const harness = createHarness();
    const parsed = parseSettlementFile('');

    const missing = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      parsed,
      payments: [payment()],
    });
    const invalid = await harness.service.match({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile({ status: 'INVALID' }),
      parsed,
      payments: [payment()],
    });

    expect(missing.fileStatus).toBe('MISSING');
    expect(invalid.fileStatus).toBe('INVALID');
    expect(missing.discrepancies).toEqual([]);
    expect(invalid.discrepancies).toEqual([]);
  });
});
