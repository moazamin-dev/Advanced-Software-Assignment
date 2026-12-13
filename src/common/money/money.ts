import Decimal from 'decimal.js';

const MONEY_DECIMAL_REGEX = /^[+-]?\d+(\.\d{1,2})?$/;

export class Money {
  static readonly CURRENCY = 'EGP' as const;

  private readonly value: Decimal;

  private constructor(value: Decimal) {
    this.value = value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  static from(value: string | Decimal | Money): Money {
    if (typeof value === 'number') {
      throw new TypeError('Money does not accept JS number; use decimal string or Decimal');
    }
    if (value instanceof Money) {
      return value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!MONEY_DECIMAL_REGEX.test(trimmed)) {
        throw new Error(`Invalid EGP decimal string: "${value}"`);
      }
      return new Money(new Decimal(trimmed));
    }
    if (Decimal.isDecimal(value)) {
      if (!value.isFinite()) {
        throw new Error('Money value must be finite');
      }
      if (value.decimalPlaces() > 2) {
        throw new Error(`Money Decimal must have at most 2 decimal places: ${value.toString()}`);
      }
      return new Money(value);
    }
    throw new TypeError('Money.from requires a decimal string, Decimal, or Money');
  }

  static zero(): Money {
    return new Money(new Decimal(0));
  }

  add(other: Money): Money {
    this.assertMoney(other);
    return new Money(this.value.plus(other.value));
  }

  sub(other: Money): Money {
    this.assertMoney(other);
    return new Money(this.value.minus(other.value));
  }

  mul(factor: string, rounding: 'HALF_UP' = 'HALF_UP'): Money {
    if (typeof factor !== 'string' || !/^[+-]?\d+(\.\d+)?$/.test(factor.trim())) {
      throw new TypeError('Money.mul requires a valid numeric string factor');
    }
    const mode = rounding === 'HALF_UP' ? Decimal.ROUND_HALF_UP : Decimal.ROUND_HALF_UP;
    const product = this.value.times(new Decimal(factor.trim())).toDecimalPlaces(2, mode);
    return new Money(product);
  }

  pct(percent: string): Money {
    if (typeof percent !== 'string' || !/^[+-]?\d+(\.\d+)?$/.test(percent.trim())) {
      throw new TypeError('Money.pct requires a valid numeric string percent');
    }
    const result = this.value
      .times(new Decimal(percent.trim()))
      .div(100)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return new Money(result);
  }

  cmp(other: Money): -1 | 0 | 1 {
    this.assertMoney(other);
    return this.value.comparedTo(other.value) as -1 | 0 | 1;
  }

  eq(other: Money): boolean {
    return this.cmp(other) === 0;
  }

  gt(other: Money): boolean {
    return this.cmp(other) === 1;
  }

  gte(other: Money): boolean {
    return this.cmp(other) >= 0;
  }

  lt(other: Money): boolean {
    return this.cmp(other) === -1;
  }

  lte(other: Money): boolean {
    return this.cmp(other) <= 0;
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isNegative(): boolean {
    return this.value.isNegative() && !this.value.isZero();
  }

  negated(): Money {
    if (this.isZero()) {
      return Money.zero();
    }
    return new Money(this.value.negated());
  }

  toString(): string {
    return this.value.toFixed(2);
  }

  toJSON(): string {
    return this.toString();
  }

  private assertMoney(other: Money): void {
    if (!(other instanceof Money)) {
      throw new TypeError('Expected Money instance');
    }
  }
}
