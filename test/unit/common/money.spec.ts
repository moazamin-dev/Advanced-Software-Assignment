import Decimal from 'decimal.js';
import { decimalTransformer } from '@app/common/money/decimal.transformer';
import { Money } from '@app/common/money/money';

describe('Money value object', () => {
  it('performs exact addition and subtraction', () => {
    const sum = Money.from('0.10').add(Money.from('0.20'));
    const diff = Money.from('10.00').sub(Money.from('3.33'));

    expect(sum.toString()).toBe('0.30');
    expect(diff.toString()).toBe('6.67');
  });

  it('rounds using HALF_UP to 2 decimal places', () => {
    expect(Money.from('2.26').pct('40').toString()).toBe('0.90');
    expect(Money.from('100.50').mul('0.01', 'HALF_UP').toString()).toBe('1.01');
    expect(Money.from('-100.50').mul('0.01', 'HALF_UP').toString()).toBe('-1.01');
  });

  it('supports comparisons and sign checks', () => {
    const zero = Money.zero();
    const pos = Money.from('10.00');
    const neg = Money.from('-5.00');

    expect(pos.gt(zero)).toBe(true);
    expect(pos.gte(Money.from('10.00'))).toBe(true);
    expect(neg.lt(zero)).toBe(true);
    expect(zero.isZero()).toBe(true);
    expect(zero.isNegative()).toBe(false);
    expect(neg.isNegative()).toBe(true);
  });

  it('rejects JS numbers', () => {
    expect(() => Money.from(10.5 as unknown as string)).toThrow(TypeError);
    expect(() => Money.from(new Decimal('10.55'))).not.toThrow();
  });

  it('enforces string boundaries and transformer round-trips', () => {
    expect(Money.from('1234.5').toString()).toBe('1234.50');
    expect(() => Money.from('12.345')).toThrow();
    expect(JSON.stringify({ amount: Money.from('12.30') })).toBe('{"amount":"12.30"}');
    expect(decimalTransformer.to('12.5')).toBe('12.50');
    expect(decimalTransformer.from('12.5000')).toBe('12.50');
  });
});
