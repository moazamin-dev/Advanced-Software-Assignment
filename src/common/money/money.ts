import Decimal from 'decimal.js';

/**
 * Exact EGP money value object.
 * - No floating point.
 * - Internal scale: 10^-4 (ten-thousandths) to support percentage math, rounded HALF_UP to cents.
 * - Serialized/stored as decimal string with 2 dp.
 *
 * `Money.from` / `sub` / `mul` / `pct` preserve the #29+ Decimal-facing API,
 * while `Money.parse` / `multiply` / `subtract` / `roundToCents` preserve the
 * #27/#28 billing and payments API.
 */

export type MoneyLike = Money | string | number | bigint;

const SCALE = 4n; // internal fixed scale = 4 decimal places
const SCALE_FACTOR = 10000n; // 10^4
const MONEY_DECIMAL_REGEX = /^[+-]?\d+(\.\d{1,2})?$/;

function pow10(n: bigint): bigint {
  let r = 1n;
  for (let i = 0n; i < n; i += 1n) r *= 10n;
  return r;
}

function assertIntegerString(raw: string): void {
  if (!/^[+-]?\d+$/.test(raw)) {
    throw new Error(`Invalid decimal integer part: "${raw}"`);
  }
}

function parseToScaled(value: string, targetScale: bigint): bigint {
  const trimmed = value.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid money amount: "${value}"`);
  }
  const sign = trimmed.startsWith('-') ? -1n : 1n;
  const unsigned = trimmed.replace(/^[+-]/, '');
  const [intPart, fracPart = ''] = unsigned.split('.');
  assertIntegerString(intPart || '0');
  if (fracPart !== '' && !/^\d+$/.test(fracPart)) {
    throw new Error(`Invalid money amount: "${value}"`);
  }
  const frac = (fracPart + '0'.repeat(Number(targetScale))).slice(0, Number(targetScale));
  const rest = fracPart.slice(Number(targetScale));
  let scaled = BigInt(intPart || '0') * pow10(targetScale) + BigInt(frac || '0');
  // round HALF_UP based on first discarded digit
  if (rest.length > 0) {
    const first = Number(rest[0]);
    if (first >= 5) scaled += 1n;
  }
  return sign * scaled;
}

function scaledToString(scaled: bigint, scale: bigint): string {
  const sign = scaled < 0n ? '-' : '';
  const abs = scaled < 0n ? -scaled : scaled;
  const factor = pow10(scale);
  const intPart = abs / factor;
  const frac = (abs % factor).toString().padStart(Number(scale), '0');
  return `${sign}${intPart.toString()}.${frac}`;
}

function roundScaledHalfUp(scaled: bigint, fromScale: bigint, toScale: bigint): bigint {
  if (toScale === fromScale) return scaled;
  if (toScale > fromScale) return scaled * pow10(toScale - fromScale);
  const diff = fromScale - toScale;
  const factor = pow10(diff);
  const sign = scaled < 0n ? -1n : 1n;
  const abs = scaled < 0n ? -scaled : scaled;
  const quotient = abs / factor;
  const remainder = abs % factor;
  const half = factor / 2n;
  const rounded = remainder >= half ? quotient + 1n : quotient;
  return sign * rounded;
}

export class Money {
  static readonly CURRENCY = 'EGP' as const;

  private readonly scaled: bigint; // SCALE (4dp)

  private constructor(scaled: bigint) {
    this.scaled = scaled;
  }

  /** Strict public constructor API: string with <=2dp, Decimal, or Money; never JS number. */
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
      return Money.parse(trimmed);
    }
    if (Decimal.isDecimal(value)) {
      if (!value.isFinite()) {
        throw new Error('Money value must be finite');
      }
      if (value.decimalPlaces() > 2) {
        throw new Error(`Money Decimal must have at most 2 decimal places: ${value.toString()}`);
      }
      return Money.parse(value.toFixed());
    }
    throw new TypeError('Money.from requires a decimal string, Decimal, or Money');
  }

  static of(value: MoneyLike): Money {
    if (value instanceof Money) return value;
    if (typeof value === 'bigint') return new Money(value * SCALE_FACTOR);
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        if (!Number.isFinite(value)) throw new Error('Invalid money number');
        return Money.parse(value.toString());
      }
      return new Money(BigInt(value) * SCALE_FACTOR);
    }
    return Money.parse(value);
  }

  static parse(value: string): Money {
    return new Money(parseToScaled(value, SCALE));
  }

  static zero(): Money {
    return new Money(0n);
  }

  static min(a: Money, b: Money): Money {
    return a.cmp(b) <= 0 ? a : b;
  }

  static max(a: Money, b: Money): Money {
    return a.cmp(b) >= 0 ? a : b;
  }

  add(other: MoneyLike): Money {
    return new Money(this.scaled + Money.of(other).scaled);
  }

  subtract(other: MoneyLike): Money {
    return new Money(this.scaled - Money.of(other).scaled);
  }

  sub(other: MoneyLike): Money {
    return this.subtract(other);
  }

  /**
   * Multiply by a decimal rate string (e.g. "0.015" for 1.5%).
   * Result is rounded HALF_UP to internal 4dp scale; callers should `roundToCents()`
   * for monetary fees/totals.
   */
  multiply(rate: string): Money {
    const rateScaled = parseToScaled(rate.trim(), SCALE);
    const raw = this.scaled * rateScaled; // scale 8
    const rounded = roundScaledHalfUp(raw, SCALE + SCALE, SCALE);
    return new Money(rounded);
  }

  /** Decimal-facing multiplication rounded HALF_UP to cents. */
  mul(factor: string, rounding: 'HALF_UP' = 'HALF_UP'): Money {
    if (typeof factor !== 'string' || !/^[+-]?\d+(\.\d+)?$/.test(factor.trim())) {
      throw new TypeError('Money.mul requires a valid numeric string factor');
    }
    void rounding;
    return this.multiply(factor.trim()).roundToCents();
  }

  /** Percent calculation, e.g. pct('40') = 40% of this amount, HALF_UP to cents. */
  pct(percent: string): Money {
    if (typeof percent !== 'string' || !/^[+-]?\d+(\.\d+)?$/.test(percent.trim())) {
      throw new TypeError('Money.pct requires a valid numeric string percent');
    }
    const pctScaled = parseToScaled(percent.trim(), SCALE);
    const raw = this.scaled * pctScaled; // result * 10^10
    const cents = roundScaledHalfUp(raw, 10n, 2n);
    return new Money(cents * pow10(SCALE - 2n));
  }

  /** Round HALF_UP to cents (2 dp). */
  roundToCents(): Money {
    return new Money(roundScaledHalfUp(this.scaled, SCALE, 2n) * pow10(SCALE - 2n));
  }

  cmp(other: MoneyLike): number {
    const o = Money.of(other).scaled;
    if (this.scaled === o) return 0;
    return this.scaled > o ? 1 : -1;
  }

  eq(other: MoneyLike): boolean {
    return this.cmp(other) === 0;
  }

  equals(other: MoneyLike): boolean {
    return this.cmp(other) === 0;
  }

  gt(other: MoneyLike): boolean {
    return this.cmp(other) > 0;
  }

  gte(other: MoneyLike): boolean {
    return this.cmp(other) >= 0;
  }

  lt(other: MoneyLike): boolean {
    return this.cmp(other) < 0;
  }

  lte(other: MoneyLike): boolean {
    return this.cmp(other) <= 0;
  }

  isNegative(): boolean {
    return this.scaled < 0n;
  }

  isZero(): boolean {
    return this.scaled === 0n;
  }

  negated(): Money {
    if (this.isZero()) {
      return Money.zero();
    }
    return new Money(-this.scaled);
  }

  /** 2dp string, e.g. "102.50" */
  toString(): string {
    const cents = roundScaledHalfUp(this.scaled, SCALE, 2n);
    return scaledToString(cents, 2n);
  }

  toJSON(): string {
    return this.toString();
  }

  /** For persistence/DTOs. */
  toCents(): bigint {
    return roundScaledHalfUp(this.scaled, SCALE, 2n);
  }

  internalScaled(): bigint {
    return this.scaled;
  }
}

export function money(value: MoneyLike): Money {
  return Money.of(value);
}
