import { createHmac } from 'crypto';
import { UnauthorizedException, NotFoundException } from '@nestjs/common';
import { BillerCallbacksController } from './biller-callbacks.controller';

describe('BillerCallbacksController (TopUpNet)', () => {
  const secret = 'cb-secret-12345678901234567890';

  function make() {
    const config = { get: jest.fn().mockReturnValue(secret) };
    const manager: any = {
      getRepository: jest.fn((entity: any) => {
        const name = entity?.name ?? String(entity);
        if (name.includes('PaymentEntity')) return { findOne: jest.fn().mockResolvedValue(null), save: jest.fn() };
        if (name.includes('BillerCallbackEntity')) return { findOne: jest.fn().mockResolvedValue(null), insert: jest.fn().mockResolvedValue({}) };
        if (name.includes('RequeryScheduleEntity')) return { update: jest.fn().mockResolvedValue({}) };
        if (name.includes('PaymentTransitionEntity')) return { insert: jest.fn().mockResolvedValue({}) };
        if (name.includes('AuditLogEntity')) return { insert: jest.fn().mockResolvedValue({}) };
        if (name.includes('LedgerEntryEntity')) return { findOne: jest.fn().mockResolvedValue(null), insert: jest.fn().mockResolvedValue({}) };
        return { findOne: jest.fn(), save: jest.fn(), insert: jest.fn(), update: jest.fn() };
      }),
      query: jest.fn().mockResolvedValue([]),
    };
    const dataSource: any = { transaction: jest.fn(async (fn: any) => fn(manager)), query: jest.fn().mockResolvedValue([]) };
    const notifications = { enqueuePaymentOutcome: jest.fn().mockResolvedValue(undefined) };
    const controller = new BillerCallbacksController(config as any, dataSource, notifications as any);
    return { controller, dataSource, manager, notifications };
  }

  it('rejects invalid signature with 401 and audits security event', async () => {
    const { controller, dataSource } = make();
    const req: any = { rawBody: Buffer.from('{"paylinkReference":"p1","status":"CONFIRMED"}'), body: { paylinkReference: 'p1', status: 'CONFIRMED' } };
    await expect(controller.topupNet(req, { 'x-signature': 'bad' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(dataSource.query).toHaveBeenCalled();
  });

  it('returns 404 for unknown reference after valid signature', async () => {
    const { controller } = make();
    const raw = JSON.stringify({ paylinkReference: 'missing', status: 'CONFIRMED' });
    const sig = createHmac('sha256', secret).update(raw).digest('hex');
    await expect(controller.topupNet({ rawBody: Buffer.from(raw), body: JSON.parse(raw) } as any, { 'x-signature': sig }))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('ignores duplicate callback (no-op) when callback already exists', async () => {
    const { controller, dataSource, manager, notifications } = make();
    const payment = { id: '1', paymentRef: 'p1', state: 'UNKNOWN', customerId: '10', agentId: null, payerWalletId: 'w1', totalAmount: '10.00', commissionAmount: '0.00' };
    manager.getRepository.mockImplementation((entity: any) => {
      const name = entity?.name ?? String(entity);
      if (name.includes('PaymentEntity')) return { findOne: jest.fn().mockResolvedValue(payment), save: jest.fn() };
      if (name.includes('BillerCallbackEntity')) return { findOne: jest.fn().mockResolvedValue({ id: 'cb1' }), insert: jest.fn() };
      return { findOne: jest.fn(), save: jest.fn(), insert: jest.fn(), update: jest.fn() };
    });
    const raw = JSON.stringify({ paylinkReference: 'p1', status: 'CONFIRMED' });
    const sig = createHmac('sha256', secret).update(raw).digest('hex');
    const res = await controller.topupNet({ rawBody: Buffer.from(raw), body: JSON.parse(raw) } as any, { 'x-signature': sig });
    expect(res).toEqual({ ok: true, deduped: true });
    expect(notifications.enqueuePaymentOutcome).not.toHaveBeenCalled();
  });
});
