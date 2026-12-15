import { Money } from './money';

describe('Money', () => {
  it('uses exact decimal arithmetic (no float drift)', () => {
    expect(Money.parse('0.10').add('0.20').toString()).toBe('0.30');
  });

  it('rounds HALF_UP to cents for multiplication results', () => {
    expect(Money.parse('150.50').multiply('0.015').roundToCents().toString()).toBe('2.26');
    expect(Money.parse('1000.10').multiply('0.015').roundToCents().toString()).toBe('15.00');
  });

  it('supports min comparison for percentage minimum fee', () => {
    const raw = Money.parse('50.00').multiply('0.015').roundToCents();
    expect(Money.max(raw, Money.parse('1.00')).toString()).toBe('1.00');
  });

  it('formats totals deterministically', () => {
    expect(Money.parse('100').add('2.50').toString()).toBe('102.50');
  });

  it('rejects invalid amounts', () => {
    expect(() => Money.parse('abc')).toThrow();
    expect(() => Money.parse('1.2.3')).toThrow();
  });
});
