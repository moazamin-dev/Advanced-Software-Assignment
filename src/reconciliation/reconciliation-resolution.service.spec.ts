import { parseNetCoResultFile } from '../biller-integration/providers/netco/netco-result.parser';
import { PaymentRecord } from '../payments/payment.contract';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { InMemoryPaymentRepository } from '../payments/testing/in-memory-payment.repository';
import { FakeWalletLedger } from '../payments/testing/fake-wallet-ledger';
import { ReconciliationResolutionService } from './reconciliation-resolution.service';
import { SettlementFileRecord } from './settlement.contract';
import { parseSettlementFile } from './settlement-file.parser';
import { InMemoryReconciliationDiscrepancyRepository } from './testing/in-memory-reconciliation.repository';

const NOW = new Date('2026-12-17T10:20:30.000Z');
const HEADER = 'paylinkReference,billerReference,amount,currency';

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-1',
    billerCode: 'ELECTROCO',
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

function settlementFile(
  overrides: Partial<SettlementFileRecord> = {},
): SettlementFileRecord {
  return {
    id: 'file-1',
    billerCode: 'ELECTROCO',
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

function createHarness(payments: readonly PaymentRecord[]) {
  const paymentRepository = new InMemoryPaymentRepository(payments);
  const wallet = new FakeWalletLedger();
  const publish = jest.fn();
  const transitionService = new PaymentTransitionService({
    repository: paymentRepository,
    events: { publish },
    now: () => NOW,
  });
  const discrepancyRepository =
    new InMemoryReconciliationDiscrepancyRepository();
  const service = new ReconciliationResolutionService({
    paymentRepository,
    transitionService,
    walletLedger: wallet,
    discrepancyRepository,
    now: () => NOW,
  });

  return {
    paymentRepository,
    wallet,
    publish,
    discrepancyRepository,
    service,
  };
}

describe('ReconciliationResolutionService', () => {
  it('completes an Unknown payment only when a valid file confirms it', async () => {
    const record = payment();
    const harness = createHarness([record]);

    const result = await harness.service.resolve({
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed: parseSettlementFile(
        [HEADER, 'PL-1,REF-1,100.00,EGP'].join('\r\n'),
      ),
      payments: [record],
    });

    expect(result.completed).toEqual(['PL-1']);
    expect(
      (await harness.paymentRepository.findById(record.id))?.state,
    ).toBe('COMPLETED');
    expect(
      await harness.paymentRepository.listTransitions(record.id),
    ).toHaveLength(1);
    expect(harness.wallet.entries).toHaveLength(0);
  });

  it('refunds only after Failed when non-receipt is explicitly confirmed', async () => {
    const record = payment({ paymentRef: 'PL-2' });
    const harness = createHarness([record]);

    const result = await harness.service.resolve({
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed: parseSettlementFile(
        [HEADER, 'PL-OTHER,REF-X,1.00,EGP'].join('\r\n'),
      ),
      payments: [record],
    });

    expect(result.refunded).toEqual(['PL-2']);
    expect(
      (await harness.paymentRepository.findById(record.id))?.state,
    ).toBe('REFUNDED');
    expect(
      (await harness.paymentRepository.listTransitions(record.id)).map(
        (transition) => transition.toState,
      ),
    ).toEqual(['FAILED', 'REFUNDED']);
    expect(harness.wallet.entries).toEqual([
      expect.objectContaining({
        paymentRef: 'PL-2',
        type: 'RELEASE',
        amount: '102.00',
        currency: 'EGP',
      }),
    ]);
  });

  it('resolves NetCo Unknown payments from verified result-file evidence', async () => {
    const paid = payment({
      id: 'payment-n1',
      paymentRef: 'PL-N1',
      billerCode: 'NETCO',
    });
    const refused = payment({
      id: 'payment-n2',
      paymentRef: 'PL-N2',
      billerCode: 'NETCO',
      principalAmount: '50.00',
      totalAmount: '51.00',
    });
    const harness = createHarness([paid, refused]);
    const netcoResult = parseNetCoResultFile(
      [
        'paylinkReference,status,billerReference,amountPiasters',
        'PL-N1,PAID,NETCO-REF-1,10000',
        'PL-N2,REFUSED,,5000',
      ].join('\r\n'),
      ['PL-N1', 'PL-N2'],
    );

    const result = await harness.service.resolve({
      billerCode: 'NETCO',
      businessDate: '2026-12-17',
      netcoResult,
      payments: [paid, refused],
    });

    expect(result.completed).toEqual(['PL-N1']);
    expect(result.refunded).toEqual(['PL-N2']);
    expect(
      (await harness.paymentRepository.findById(paid.id))?.state,
    ).toBe('COMPLETED');
    expect(
      (await harness.paymentRepository.findById(refused.id))?.state,
    ).toBe('REFUNDED');
    expect(harness.wallet.entries).toHaveLength(1);
  });

  it('never implies non-receipt from a missing or invalid file', async () => {
    const record = payment();
    const harness = createHarness([record]);

    const missing = await harness.service.resolve({
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      payments: [record],
    });
    const invalid = await harness.service.resolve({
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile({ status: 'INVALID' }),
      parsed: parseSettlementFile(''),
      payments: [record],
    });

    expect(missing.unchanged).toEqual(['PL-1']);
    expect(invalid.unchanged).toEqual(['PL-1']);
    expect(
      (await harness.paymentRepository.findById(record.id))?.state,
    ).toBe('UNKNOWN');
    expect(
      await harness.paymentRepository.listTransitions(record.id),
    ).toHaveLength(0);
    expect(harness.wallet.entries).toHaveLength(0);
  });

  it('records a discrepancy without altering an already Completed payment', async () => {
    const record = payment({ state: 'COMPLETED' });
    const harness = createHarness([record]);

    const result = await harness.service.resolve({
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed: parseSettlementFile(
        [HEADER, 'PL-1,REF-1,99.99,EGP'].join('\r\n'),
      ),
      payments: [record],
    });

    expect(result.discrepancies).toEqual([
      expect.objectContaining({
        paylinkReference: 'PL-1',
        reason: 'AMOUNT_MISMATCH',
      }),
    ]);
    expect(
      (await harness.paymentRepository.findById(record.id))?.state,
    ).toBe('COMPLETED');
    expect(
      await harness.paymentRepository.listTransitions(record.id),
    ).toHaveLength(0);
    expect(harness.discrepancyRepository.all()).toHaveLength(1);
  });

  it('is idempotent when resolution is re-run', async () => {
    const record = payment({ paymentRef: 'PL-2' });
    const harness = createHarness([record]);
    const input = {
      billerCode: 'ELECTROCO',
      businessDate: '2026-12-17',
      settlementFile: settlementFile(),
      parsed: parseSettlementFile(
        [HEADER, 'PL-OTHER,REF-X,1.00,EGP'].join('\r\n'),
      ),
      payments: [record],
    };

    await harness.service.resolve(input);
    await harness.service.resolve(input);

    expect(
      await harness.paymentRepository.listTransitions(record.id),
    ).toHaveLength(2);
    expect(harness.wallet.entries).toHaveLength(1);
  });
});
