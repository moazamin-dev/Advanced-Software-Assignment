import { DataSource } from 'typeorm';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';
import { BillerEntity } from '../billing/entities/biller.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { RequeryScheduleEntity } from '../payments/entities/requery-schedule.entity';
import { PaymentState } from '../payments/state/payment-state';
import { ReconciliationDiscrepancyEntity } from './entities/reconciliation-discrepancy.entity';
import { NetCoBatchService } from './netco-batch.service';

function payment(overrides: Partial<PaymentEntity> = {}): PaymentEntity {
  return {
    id: '1',
    paymentRef: 'PL-1',
    quoteId: '10',
    customerId: '9',
    payerWalletId: '5',
    agentId: null,
    billerId: '2',
    subscriberIdentifier: 'cust2000',
    principalAmount: '100.00',
    serviceFee: '2.50',
    totalAmount: '102.50',
    commissionAmount: '0.00',
    currency: 'EGP',
    state: PaymentState.SENT_TO_BILLER,
    billerReference: 'NETCO-BATCH-2026-12-20.csv',
    failureReason: null,
    cairoBusinessDate: '2026-12-20',
    createdAt: new Date('2026-12-20T10:00:00Z'),
    finalizedAt: null,
    ...overrides,
  };
}

describe('NetCoBatchService', () => {
  const transitions: unknown[] = [];
  const ledgerEntries: unknown[] = [];
  const discrepancies: unknown[] = [];
  let payments: PaymentEntity[];
  let biller: { id: string; code: string };
  let service: NetCoBatchService;
  let notifications: { enqueuePaymentOutcome: jest.Mock };

  beforeEach(() => {
    biller = { id: '2', code: 'NETCO' };
    transitions.length = 0;
    ledgerEntries.length = 0;
    discrepancies.length = 0;
    payments = [payment()];

    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === PaymentEntity) {
          return {
            findOne: jest.fn(async ({ where }: { where: { id?: string; paymentRef?: string } }) =>
              payments.find((p) => (where.id ? p.id === where.id : p.paymentRef === where.paymentRef)) ?? null,
            ),
            save: jest.fn(async (p: PaymentEntity) => p),
          };
        }
        if (entity === PaymentTransitionEntity) {
          return { insert: jest.fn(async (row: unknown) => transitions.push(row)) };
        }
        if (entity === LedgerEntryEntity) {
          return {
            findOne: jest.fn(async () => null),
            insert: jest.fn(async (row: unknown) =>
              ledgerEntries.push(...(Array.isArray(row) ? row : [row])),
            ),
          };
        }
        if (entity === RequeryScheduleEntity) {
          return { update: jest.fn(async () => undefined) };
        }
        if (entity === AuditLogEntity) {
          return { insert: jest.fn(async () => undefined) };
        }
        if (entity === ReconciliationDiscrepancyEntity) {
          return { insert: jest.fn(async (row: unknown) => discrepancies.push(row)) };
        }
        if (entity === BillerEntity) {
          return {
            findOne: jest.fn(async ({ where }: { where: { code: string } }) =>
              where.code === biller.code ? biller : null,
            ),
          };
        }
        throw new Error('unexpected repository');
      },
      query: jest.fn(async () => []),
    };

    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === PaymentEntity) {
          return {
            find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
              payments.filter((p) =>
                Object.keys(where).every((k) => String((p as unknown as Record<string, unknown>)[k]) === String(where[k])),
              ),
            ),
          };
        }
        return manager.getRepository(entity);
      },
      transaction: jest.fn(async (work: (m: unknown) => Promise<unknown>) => work(manager)),
    };
    notifications = { enqueuePaymentOutcome: jest.fn(async () => undefined) };
    service = new NetCoBatchService(
      dataSource as unknown as DataSource,
      notifications as never,
    );
  });

  it('uploads a FundsHeld batch for the selected biller and moves it to SentToBiller', async () => {
    payments = [payment({ state: PaymentState.FUNDS_HELD, billerReference: null })];

    const result = await service.uploadBatch('NETCO', '2026-12-20');

    expect(result.paymentCount).toBe(1);
    expect(result.batchFileName).toBe('NETCO-BATCH-2026-12-20.csv');
    expect(result.csv).toContain('PL-1');
    expect(payments[0].state).toBe(PaymentState.SENT_TO_BILLER);
    expect(payments[0].billerReference).toBe('NETCO-BATCH-2026-12-20.csv');
    expect(transitions).toEqual([
      expect.objectContaining({ fromState: PaymentState.FUNDS_HELD, toState: PaymentState.SENT_TO_BILLER }),
    ]);
  });

  it('resolves a PAID result line to Completed with a capture and notification', async () => {
    const summary = await service.importResults('NETCO',
      'paylinkReference,status,billerReference,amountPiasters\nPL-1,PAID,NETCO-REF-1,10000\n',
    );

    expect(summary.paid).toBe(1);
    expect(payments[0].state).toBe(PaymentState.COMPLETED);
    expect(payments[0].billerReference).toBe('NETCO-REF-1');
    expect(transitions).toEqual([
      expect.objectContaining({ fromState: PaymentState.SENT_TO_BILLER, toState: PaymentState.COMPLETED }),
    ]);
    expect(ledgerEntries).toEqual([
      expect.objectContaining({ entryType: 'CAPTURE', bucket: 'HELD', amount: '-102.50' }),
    ]);
    expect(notifications.enqueuePaymentOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRef: 'PL-1', kind: 'COMPLETED' }),
    );
  });

  it('resolves a REFUSED result line to Failed then Refunded with a release', async () => {
    const summary = await service.importResults('NETCO',
      'paylinkReference,status,billerReference,amountPiasters\nPL-1,REFUSED,,10000\n',
    );

    expect(summary.refused).toBe(1);
    expect(payments[0].state).toBe(PaymentState.REFUNDED);
    expect(transitions).toEqual([
      expect.objectContaining({ fromState: PaymentState.SENT_TO_BILLER, toState: PaymentState.FAILED }),
      expect.objectContaining({ fromState: PaymentState.FAILED, toState: PaymentState.REFUNDED }),
    ]);
    expect(ledgerEntries).toEqual([
      expect.objectContaining({ entryType: 'RELEASE', bucket: 'HELD', amount: '-102.50' }),
      expect.objectContaining({ entryType: 'RELEASE', bucket: 'AVAILABLE', amount: '102.50' }),
    ]);
    expect(notifications.enqueuePaymentOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRef: 'PL-1', kind: 'FAILED' }),
    );
  });

  it('accepts the same result format for a non-NetCo biller and normalizes statuses', async () => {
    biller.code = 'TEST';

    const summary = await service.importResults(
      'TEST',
      'paylinkReference,status,billerReference,amountPiasters\nPL-1,SUCCESS,TEST-REF,10000\n',
    );

    expect(summary.paid).toBe(1);
    expect(payments[0].state).toBe(PaymentState.COMPLETED);
    expect(payments[0].billerReference).toBe('TEST-REF');
  });

  it('flags a payment missing from the result file without refunding it', async () => {
    const summary = await service.importResults('NETCO',
      'paylinkReference,status,billerReference,amountPiasters\n',
    );

    expect(summary.unresolved).toBe(1);
    expect(payments[0].state).toBe(PaymentState.SENT_TO_BILLER);
    expect(ledgerEntries).toHaveLength(0);
    expect(discrepancies).toEqual([
      expect.objectContaining({ paymentRef: 'PL-1', reason: 'NETCO_RESULT_MISSING_IN_RESULT' }),
    ]);
  });

  it('flags an amount mismatch and leaves the payment unresolved', async () => {
    const summary = await service.importResults('NETCO',
      'paylinkReference,status,billerReference,amountPiasters\nPL-1,PAID,NETCO-REF-1,9999\n',
    );

    expect(summary.skipped).toBe(1);
    expect(payments[0].state).toBe(PaymentState.SENT_TO_BILLER);
    expect(discrepancies).toEqual([
      expect.objectContaining({ paymentRef: 'PL-1', reason: 'NETCO_RESULT_AMOUNT_MISMATCH' }),
    ]);
  });
});
