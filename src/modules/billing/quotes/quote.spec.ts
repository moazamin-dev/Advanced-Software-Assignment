import { Money } from '../../../common/money/money';
import { assertAmountWithinSinglePaymentLimits, buildQuoteRecord, computeQuoteExpiry, isQuoteExpired } from './quote';

describe('Quote rules (FR-8)', () => {
  it('creates a 7-day quote with locked amount and total', () => {
    const createdAt = new Date('2026-12-01T10:00:00Z');
    const quote = buildQuoteRecord({
      quoteId: 'q1',
      billerCode: 'ELECTROCO',
      serviceCode: 'ELECTRICITY',
      subscriberIdentifier: '12345678',
      principal: Money.parse('100.00'),
      fee: Money.parse('2.50'),
      createdAt,
    });
    expect(quote.billAmount).toBe('100.00');
    expect(quote.quotedFee).toBe('2.50');
    expect(quote.totalAmount).toBe('102.50');
    expect(quote.expiresAt.toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });

  it('detects expired quote', () => {
    const createdAt = new Date('2026-12-01T10:00:00Z');
    const expiresAt = computeQuoteExpiry(createdAt);
    expect(isQuoteExpired({ expiresAt }, new Date('2026-12-08T10:00:00Z'))).toBe(false);
    expect(isQuoteExpired({ expiresAt }, new Date('2026-12-08T10:00:01Z'))).toBe(true);
  });

  it('enforces single-payment range 5.00 - 10000.00', () => {
    expect(() => assertAmountWithinSinglePaymentLimits(Money.parse('4.99'))).toThrow(/outside/);
    expect(() => assertAmountWithinSinglePaymentLimits(Money.parse('5.00'))).not.toThrow();
    expect(() => assertAmountWithinSinglePaymentLimits(Money.parse('10000.00'))).not.toThrow();
    expect(() => assertAmountWithinSinglePaymentLimits(Money.parse('10000.01'))).toThrow(/outside/);
  });
});
