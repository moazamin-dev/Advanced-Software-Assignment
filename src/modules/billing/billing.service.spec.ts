import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { BillingService, InquiryRequest, QuoteExpiredError } from './billing.service';
import { DEFAULT_BILLERS } from './billers/biller.catalog';

describe('BillingService inquiry/quotes (FR-7/FR-8/FR-16)', () => {
  const factory = new BillerAdapterFactory();
  const inquire = (svc: BillingService, req: Omit<InquiryRequest, 'customerId'>) =>
    svc.inquire({ ...req, customerId: '99' });

  it('lists active billers and hides disabled ones (FR-7)', async () => {
    const billers = DEFAULT_BILLERS.map((b) => (b.code === 'AQUACO' ? { ...b, active: false } : b));
    const svc = BillingService.inMemory(factory, billers, []);
    const codes = (await svc.listBillers()).map((b) => b.code);
    expect(codes).toContain('ELECTROCO');
    expect(codes).not.toContain('AQUACO');
  });

  it('creates ElectroCo inquiry quote with fixed fee (FR-8.1)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, []);
    const res = await inquire(svc, {
      billerCode: 'ELECTROCO',
      subscriberIdentifier: '12345678',
      now: new Date('2026-12-01T10:00:00Z'),
    });
    expect(res.quote.billAmount).toBe('100.00');
    expect(res.quote.quotedFee).toBe('2.50');
    expect(res.quote.totalAmount).toBe('102.50');
    expect(res.quote.expiresAt.toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });

  it('calculates TopUpNet percentage fee with min and HALF_UP (FR-8.2 / FR-16)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, []);
    const low = await inquire(svc, { billerCode: 'TOPUPNET', subscriberIdentifier: '01012345678', requestedAmount: '50.00' });
    const mid = await inquire(svc, { billerCode: 'TOPUPNET', subscriberIdentifier: '01012345678', requestedAmount: '150.50' });
    expect(low.quote.quotedFee).toBe('1.00');
    expect(mid.quote.quotedFee).toBe('2.26');
  });

  it('calculates NetCo tiered boundary fees (FR-8.2 / FR-16)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, []);
    const at200 = await inquire(svc, { billerCode: 'NETCO', subscriberIdentifier: 'cust2000', requestedAmount: '200.00' });
    const above = await inquire(svc, { billerCode: 'NETCO', subscriberIdentifier: 'cust2000', requestedAmount: '200.01' });
    expect(at200.quote.quotedFee).toBe('2.00');
    expect(above.quote.quotedFee).toBe('4.00');
  });

  it('applies active promotion (0 fee) in Cairo inclusive window (FR-8.3 / FR-16.4)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, [
      { billerCode: 'NETCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true },
    ]);
    const res = await inquire(svc, {
      billerCode: 'NETCO',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      now: new Date('2026-12-10T21:30:00Z'), // 23:30 Cairo
    });
    expect(res.quote.quotedFee).toBe('0.00');
    expect(res.quote.totalAmount).toBe('200.00');
  });

  it('rejects out-of-range single payment amount (FR-8.6)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, []);
    await expect(
      inquire(svc, { billerCode: 'TOPUPNET', subscriberIdentifier: '01012345678', requestedAmount: '4.99' }),
    ).rejects.toThrow(/outside the allowed single-payment limits/);
    await expect(
      inquire(svc, { billerCode: 'TOPUPNET', subscriberIdentifier: '01012345678', requestedAmount: '10000.01' }),
    ).rejects.toThrow(/outside the allowed single-payment limits/);
  });

  it('rejects expired quote (FR-8.4)', async () => {
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, []);
    const res = await inquire(svc, { billerCode: 'ELECTROCO', subscriberIdentifier: '12345678', now: new Date('2026-12-01T10:00:00Z') });
    await expect(svc.assertQuoteUsable(res.quote.quoteId, new Date('2026-12-09T00:00:00Z'))).rejects.toThrow(QuoteExpiredError);
  });

  it('detects fee/total change at payment time for re-confirmation (FR-8/FR-16.6)', async () => {
    const promos = [{ billerCode: 'NETCO', startDate: '2026-12-01', endDate: '2026-12-10', active: true }];
    const svc = BillingService.inMemory(factory, DEFAULT_BILLERS, promos);
    const res = await inquire(svc, {
      billerCode: 'NETCO',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      now: new Date('2026-12-10T21:30:00Z'),
    });
    // after promo ends
    const evalAfter = await svc.evaluateFeeAtPaymentTime(res.quote, new Date('2026-12-10T22:05:00Z'));
    expect(evalAfter.changed).toBe(true);
    expect(evalAfter.fee.toString()).toBe('2.00');
    expect(evalAfter.total.toString()).toBe('202.00');
  });
});
