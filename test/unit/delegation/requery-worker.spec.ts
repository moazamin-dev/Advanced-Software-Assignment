import { RequeryWorkerService } from '../../../src/modules/worker/requery.worker';
import { PaymentState } from '../../../src/modules/payments/state/payment-state';

describe('RequeryWorkerService (coverage)', () => {
  function make(options: {
    payment?: any;
    biller?: any;
    due?: any[];
    queryStatus?: jest.Mock;
  } = {}) {
    const payment = options.payment ?? {
      id: 'p1',
      paymentRef: 'pay-requery',
      state: PaymentState.UNKNOWN,
      totalAmount: '102.50',
      commissionAmount: '0.00',
      payerWalletId: 'wallet-1',
      customerId: 'customer-1',
      agentId: null,
      billerId: 'b1',
      billerReference: null,
    };
    const biller = options.biller ?? { id: 'b1', code: 'ELECTROCO' };
    const schedule = {
      id: 's1',
      paymentId: 'p1',
      status: 'PENDING',
      scheduledAt: new Date(Date.now() - 1000),
      executedAt: null,
      lastError: null,
      resultOutcome: null,
    };
    const schedules = {
      find: jest.fn().mockResolvedValue(options.due ?? [schedule]),
      save: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const payments = { findOne: jest.fn().mockResolvedValue(payment) };
    const billers = { findOne: jest.fn().mockResolvedValue(biller) };
    const ledger = { findOne: jest.fn().mockResolvedValue(null), insert: jest.fn().mockResolvedValue(undefined) };
    const transitions = { insert: jest.fn().mockResolvedValue(undefined) };
    const audit = { insert: jest.fn().mockResolvedValue(undefined) };
    const manager = {
      getRepository: jest.fn((entity: any) => {
        const name = entity?.name ?? String(entity);
        if (name.includes('PaymentEntity')) return { findOne: jest.fn().mockResolvedValue(payment), save: jest.fn().mockResolvedValue(undefined) };
        if (name.includes('PaymentTransitionEntity')) return transitions;
        if (name.includes('LedgerEntryEntity')) return ledger;
        if (name.includes('AuditLogEntity')) return audit;
        return { findOne: jest.fn(), save: jest.fn(), insert: jest.fn(), update: jest.fn() };
      }),
      query: jest.fn().mockResolvedValue([{ id: 'agent-wallet' }]),
    };
    const dataSource = { transaction: jest.fn(async (fn: any) => fn(manager)) };
    const facade = { queryStatus: options.queryStatus ?? jest.fn().mockResolvedValue({ outcome: 'UNKNOWN' }) };
    const notifications = { enqueuePaymentOutcome: jest.fn().mockResolvedValue(undefined) };
    const worker = new RequeryWorkerService(
      dataSource as any,
      facade as any,
      notifications as any,
      schedules as any,
      payments as any,
      billers as any,
    );
    return { worker, payment, biller, schedule, schedules, payments, billers, ledger, transitions, audit, manager, dataSource, facade, notifications };
  }

  it('returns zero when no schedules are due', async () => {
    const h = make({ due: [] });
    await expect(h.worker.processDue(50)).resolves.toBe(0);
    expect(h.facade.queryStatus).not.toHaveBeenCalled();
  });

  it('cancels a schedule whose payment is missing or already resolved', async () => {
    const missing = make();
    missing.payments.findOne.mockResolvedValue(null);
    await expect(missing.worker.processDue()).resolves.toBe(1);
    expect(missing.schedules.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED', lastError: 'payment not found' }),
    );

    const resolved = make({ payment: { id: 'p1', state: PaymentState.COMPLETED } });
    await expect(resolved.worker.processDue()).resolves.toBe(1);
    expect(resolved.schedules.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED', lastError: 'payment resolved: COMPLETED' }),
    );
  });

  it('cancels a schedule when the biller is missing and records query errors', async () => {
    const noBiller = make();
    noBiller.billers.findOne.mockResolvedValue(null);
    await expect(noBiller.worker.processDue()).resolves.toBe(1);
    expect(noBiller.schedules.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED', lastError: 'biller not found' }),
    );

    const failedQuery = make({ queryStatus: jest.fn().mockRejectedValue(new Error('network down')) });
    await expect(failedQuery.worker.processDue()).resolves.toBe(1);
    expect(failedQuery.schedules.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'EXECUTED', resultOutcome: 'ERROR', lastError: 'network down' }),
    );
  });

  it('leaves an UNKNOWN query result pending for the next 1/5/15 minute attempt', async () => {
    const h = make({ queryStatus: jest.fn().mockResolvedValue({ outcome: 'UNKNOWN', message: 'PENDING' }) });
    await expect(h.worker.processDue()).resolves.toBe(1);
    expect(h.schedules.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'EXECUTED', resultOutcome: 'UNKNOWN' }),
    );
    expect(h.dataSource.transaction).not.toHaveBeenCalled();
    expect(h.notifications.enqueuePaymentOutcome).not.toHaveBeenCalled();
  });

  it('resolves an UNKNOWN payment as COMPLETED and captures the hold once', async () => {
    const h = make({
      queryStatus: jest.fn().mockResolvedValue({ outcome: 'COMPLETED', billerReference: 'ECO-9' }),
    });
    await expect(h.worker.processDue()).resolves.toBe(1);
    expect(h.payment.state).toBe(PaymentState.COMPLETED);
    expect(h.transitions.insert).toHaveBeenCalledWith(expect.objectContaining({ triggerSource: 'REQUERY_CONFIRMED' }));
    expect(h.ledger.insert).toHaveBeenCalledWith(expect.objectContaining({ entryType: 'CAPTURE', bucket: 'HELD' }));
    expect(h.audit.insert).toHaveBeenCalledWith(expect.objectContaining({ action: 'ledger.capture' }));
    expect(h.schedules.update).toHaveBeenCalledWith(
      { paymentId: 'p1', status: 'PENDING' },
      { status: 'CANCELLED' },
    );
    expect(h.notifications.enqueuePaymentOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'COMPLETED', paymentRef: 'pay-requery' }),
    );
  });

  it('resolves an UNKNOWN payment as FAILED -> REFUNDED with a single release', async () => {
    const h = make({
      queryStatus: jest.fn().mockResolvedValue({ outcome: 'FAILED', message: 'biller refused' }),
    });
    await expect(h.worker.processDue()).resolves.toBe(1);
    expect(h.payment.state).toBe(PaymentState.REFUNDED);
    expect(h.transitions.insert).toHaveBeenCalledWith(expect.objectContaining({ triggerSource: 'REQUERY_REFUSED' }));
    expect(h.transitions.insert).toHaveBeenCalledWith(expect.objectContaining({ triggerSource: 'REQUERY_REFUND' }));
    expect(h.ledger.insert).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ entryType: 'RELEASE', bucket: 'HELD' }),
      expect.objectContaining({ entryType: 'RELEASE', bucket: 'AVAILABLE' }),
    ]));
    expect(h.audit.insert).toHaveBeenCalledWith(expect.objectContaining({ action: 'ledger.release' }));
    expect(h.notifications.enqueuePaymentOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'FAILED', reason: 'biller refused' }),
    );
  });
});
