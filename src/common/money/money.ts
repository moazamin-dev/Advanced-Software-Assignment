/**
 * Exact EGP money value object.
 * - No floating point.
 * - Internal scale: 10^-4 (ten-thousandths) to support percentage math, rounded HALF_UP to cents.
 * - Serialized/stored as decimal string with 2 dp.
 */

export type MoneyLike = Money | string | number | bigint;

const SCALE = 4n; // internal fixed scale = 4 decimal places
const SCALE_FACTOR = 10000n; // 10^4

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
    // if exactly half (5 followed by only zeros) HALF_UP means round away from zero; same here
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
  private readonly scaled: bigint; // SCALE (4dp)

  private constructor(scaled: bigint) {
    if (!Number.isFinite(Number(scaled)) && typeof scaled !== 'bigint') {
      throw new Error('Invalid money internal value');
    }
    this.scaled = scaled;
  }

  static of(value: MoneyLike): Money {
    if (value instanceof Money) return value;
    if (typeof value === 'bigint') return new Money(value * SCALE_FACTOR);
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        // allow integer numbers only to avoid float accidents; prefer strings
        if (!Number.isFinite(value)) throw new Error('Invalid money number');
        // convert via string but warn by restricting to safe decimals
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

  /** Round HALF_UP to cents (2 dp). */
  roundToCents(): Money {
    return new Money(roundScaledHalfUp(this.scaled, SCALE, 2n) * pow10(SCALE - 2n));
  }

  cmp(other: MoneyLike): number {
    const o = Money.of(other).scaled;
    if (this.scaled === o) return 0;
    return this.scaled > o ? 1 : -1;
  }

  isNegative(): boolean {
    return this.scaled < 0n;
  }

  isZero(): boolean {
    return this.scaled === 0n;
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

  equals(other: MoneyLike): boolean {
    return this.cmp(other) === 0;
  }
}

export function money(value: MoneyLike): Money {
  return Money.of(value);
}
