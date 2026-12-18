import { createHmac } from 'crypto';
import { Money } from '../../../src/common/money/money';
import { LedgerBucket, LedgerEntryType } from '../../../src/common/contracts/enums';
import { LedgerWalletGate } from '../../../src/modules/ledger/ledger-wallet.gate';
import { NotificationsService } from '../../../src/modules/notifications/notifications.service';
import { BillerCallbacksController } from '../../../src/modules/callbacks/biller-callbacks.controller';
import { ReconciliationService } from '../../../src/modules/reconciliation/reconciliation.service';
import { PaymentState } from '../../../src/modules/payments/state/payment-state';

describe('Phase 2 operational hard cases', () => {
  it('HC-5: concurrent holds cannot make the ledger-derived balance negative', async () => {
    let available = Money.parse('100.00');
    let held = Money.zero();
    const lockReleases: Array<() => void> = [];
    let lockTail = Promise.resolve();

    const ledger = {
      sumByBucket: jest.fn(async (_walletId: string, bucket: LedgerBucket) =>
        bucket === LedgerBucket.AVAILABLE ? available : held,
      ),
      append: jest.fn(async (entries: readonly { bucket: LedgerBucket; amount: Money; entryType: LedgerEntryType }[]) => {
        for (const entry of entries) {
          if (entry.bucket === LedgerBucket.AVAILABLE) {
            available = available.add(entry.amount).roundToCents();
          } else {
            held = held.add(entry.amount).roundToCents();
          }
        }
        lockReleases.shift()?.();
      }),
    };
    const manager = {
      createQueryBuilder: jest.fn(() => {
        const acquired = lockTail;
        lockTail = new Promise<void>((resolve) => { lockReleases.push(resolve); });
        return {
          select: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn(async () => { await acquired; return { id: 'wallet-1' }; }),
        };
      }),
      query: jest.fn().mockResolvedValue([{ id: 'payment-1' }]),
    };
    const gate = new LedgerWalletGate(
      { manager } as any,
      ledger as any,
    );

    const results = await Promise.all([
      gate.hold({
        walletId: 'wallet-1',
        paymentRef: 'pay-race-1',
        amount: Money.parse('100.00'),
        cairoBusinessDate: '2026-12-15',
        actorId: 'actor-1',
      }),
      gate.hold({
        walletId: 'wallet-1',
        paymentRef: 'pay-race-2',
        amount: Money.parse('100.00'),
        cairoBusinessDate: '2026-12-15',
        actorId: 'actor-2',
      }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
    expect(available.toString()).toBe('0.00');
    expect(available.cmp(Money.zero())).toBeGreaterThanOrEqual(0);
    expect(held.toString()).toBe('100.00');
    expect(manager.createQueryBuilder).toHaveBeenCalledTimes(2);
    expect(ledger.append).toHaveBeenCalledTimes(1);
    expect(ledger.append.mock.calls[0][0].map((e) => e.entryType)).toEqual([
      LedgerEntryType.HOLD,
      LedgerEntryType.HOLD,
    ]);
  });

  it('HC-6: an SMS provider outage retries then marks the notification UNDELIVERED without throwing', async () => {
    const row: any = {
      id: 'notif-1',
      paymentRef: 'pay-sms',
      kind: 'FAILED',
      channel: 'SMS',
      recipientType: 'CUSTOMER',
      recipientAccountId: 'customer-1',
      status: 'PENDING',
      attemptCount: 0,
      maxAttempts: 4,
      nextAttemptAt: new Date(Date.now() - 1000),
      lastError: null,
      updatedAt: new Date(),
    };
    const send = jest.fn().mockRejectedValue(new Error('SMS gateway down'));
    const repository = {
      find: jest.fn().mockImplementation(async () => [row]),
      save: jest.fn().mockImplementation(async (saved: any) => { Object.assign(row, saved); return row; }),
    };
    const dataSource = { query: jest.fn().mockResolvedValue([{ mobile_number: '01000000000' }]) };
    const redis = { zadd: jest.fn().mockResolvedValue(1) };
    const service = new NotificationsService(
      dataSource as any,
      repository as any,
      { send } as any,
      redis as any,
    );

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(service.processDue(1)).resolves.toBe(1);
      expect(row.attemptCount).toBe(attempt);
    }

    expect(send).toHaveBeenCalledTimes(4);
    expect(row.status).toBe('UNDELIVERED');
    expect(row.lastError).toContain('SMS gateway down');
    expect(repository.save).toHaveBeenCalledTimes(4);
    expect(redis.zadd).toHaveBeenCalledTimes(3); // retries 1-3, not the final give-up
  });

  it('HC-7: a conflicting TopUpNet callback is deduped and flagged, not applied', async () => {
    const secret = 'cb-secret-12345678901234567890';
    const raw = JSON.stringify({ paylinkReference: 'pay-callback', status: 'FAILED', billerReference: 'TOP-1' });
    const sig = createHmac('sha256', secret).update(raw).digest('hex');
    const payment = {
      id: '1',
      paymentRef: 'pay-callback',
      state: PaymentState.COMPLETED,
      customerId: '10',
      agentId: null,
      payerWalletId: 'w1',
      totalAmount: '10.00',
      commissionAmount: '0.00',
    };
    const manager: any = {
      getRepository: jest.fn((entity: any) => {
        const name = entity?.name ?? String(entity);
        if (name.includes('PaymentEntity')) return { findOne: jest.fn().mockResolvedValue(payment), save: jest.fn() };
        if (name.includes('BillerCallbackEntity')) return { findOne: jest.fn().mockResolvedValue(null), insert: jest.fn().mockResolvedValue({}) };
        if (name.includes('AuditLogEntity')) return { insert: jest.fn().mockResolvedValue({}) };
        return { findOne: jest.fn(), save: jest.fn(), insert: jest.fn(), update: jest.fn() };
      }),
      query: jest.fn().mockResolvedValue([]),
    };
    const dataSource: any = { transaction: jest.fn(async (fn: any) => fn(manager)), query: jest.fn().mockResolvedValue([]) };
    const notifications = { enqueuePaymentOutcome: jest.fn().mockResolvedValue(undefined) };
    const controller = new BillerCallbacksController(
      { get: jest.fn().mockReturnValue(secret) } as any,
      dataSource,
      notifications as any,
    );

    const result = await controller.topupNet(
      { rawBody: Buffer.from(raw), body: JSON.parse(raw) } as any,
      { 'x-signature': sig },
    );

    expect(result).toEqual({ ok: true, deduped: true });
    expect(payment.state).toBe(PaymentState.COMPLETED);
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('CONFLICTING_CALLBACK_FINAL_STATE'),
      expect.any(Array),
    );
    expect(notifications.enqueuePaymentOutcome).not.toHaveBeenCalled();
  });

  it('HC-8: a settlement amount mismatch is flagged and never rewrites a completed payment', async () => {
    const discrepancies: any[] = [];
    const biller = { id: 'b1', code: 'ELECTROCO', name: 'ElectroCo' };
    const payment = {
      id: 'p1',
      paymentRef: 'pay-settlement',
      state: PaymentState.COMPLETED,
      totalAmount: '102.50',
      billerId: 'b1',
      billerReference: 'ECO-1',
      cairoBusinessDate: '2026-12-15',
    };
    const files = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value: any) => ({ ...value, id: 'file-1' })),
      save: jest.fn().mockImplementation(async (value: any) => ({ ...value, id: 'file-1' })),
    };
    const service = new ReconciliationService(
      { transaction: jest.fn(async (fn: any) => fn({ getRepository: jest.fn() })) } as any,
      { enqueuePaymentOutcome: jest.fn().mockResolvedValue(undefined) } as any,
      files as any,
      { create: jest.fn((v: any) => v), save: jest.fn(async (v: any) => { discrepancies.push(v); return v; }) } as any,
      { findOne: jest.fn().mockResolvedValue(payment), find: jest.fn().mockResolvedValue([]) } as any,
      { findOne: jest.fn().mockResolvedValue(biller) } as any,
      { findOne: jest.fn().mockResolvedValue(biller) } as any,
    );

    const result = await service.importSettlementFile({
      billerCode: 'ELECTROCO',
      raw: 'payment_ref,status,amount,billerReference\npay-settlement,PAID,999.00,ECO-1\n',
    });

    expect(result.status).toBe('PROCESSED');
    expect(result.summary.discrepancies).toBe(1);
    expect(result.summary.resolvedCompleted).toBe(0);
    expect(discrepancies).toHaveLength(1);
    expect(discrepancies[0].reason).toBe('COMPLETED_MISMATCH');
    expect(discrepancies[0].detailsJson).toContain('999.00');
    expect(payment.state).toBe(PaymentState.COMPLETED);
  });

  it('HC-9: re-uploading the same settlement file is a no-op', async () => {
    const existing = { id: 'file-1', fileHash: 'sha', status: 'PROCESSED' };
    const payments = { findOne: jest.fn(), find: jest.fn() };
    const service = new ReconciliationService(
      {} as any,
      {} as any,
      { findOne: jest.fn().mockResolvedValue(existing), create: jest.fn(), save: jest.fn() } as any,
      { create: jest.fn(), save: jest.fn() } as any,
      payments as any,
      { findOne: jest.fn() } as any,
      { findOne: jest.fn() } as any,
    );

    const result = await service.importSettlementFile({
      billerCode: 'ELECTROCO',
      raw: 'payment_ref,status\npay-1,PAID\n',
    });

    expect(result).toMatchObject({ status: 'DUPLICATE', duplicate: true, fileId: 'file-1' });
    expect(payments.findOne).not.toHaveBeenCalled();
  });
});
