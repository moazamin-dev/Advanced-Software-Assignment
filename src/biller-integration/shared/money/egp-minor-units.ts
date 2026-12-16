/**
 * Exact EGP arithmetic in integer piasters (minor units).
 *
 * Amounts cross the biller boundary as decimal strings. They are parsed
 * digit-by-digit into integers so that `0.10 + 0.20` is exactly `0.30` and no
 * binary floating point ever touches money (NFR-9).
 */

/** One Egyptian pound is 100 piasters. */
export const EGP_MINOR_UNITS_PER_EGP = 100;

const AMOUNT_PATTERN = /^\d+(?:\.\d{1,2})?$/;

/** Raised when an EGP amount or piaster value cannot be represented exactly. */
export class InvalidEgpAmountError extends Error {
  constructor(
    readonly value: unknown,
    reason: string,
  ) {
    super(`Invalid EGP amount ${JSON.stringify(value)}: ${reason}`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Parses a non-negative EGP decimal string into integer piasters.
 * Accepts at most two fraction digits and no sign, separators or exponent.
 */
export function toMinorUnits(amount: string): number {
  if (typeof amount !== 'string' || !AMOUNT_PATTERN.test(amount)) {
    throw new InvalidEgpAmountError(
      amount,
      'expected a non-negative decimal string with at most 2 fraction digits',
    );
  }

  const [whole, fraction = ''] = amount.split('.');
  const minorUnits =
    BigInt(whole) * BigInt(EGP_MINOR_UNITS_PER_EGP) +
    BigInt(fraction.padEnd(2, '0'));
  const result = Number(minorUnits);

  if (!Number.isSafeInteger(result)) {
    throw new InvalidEgpAmountError(
      amount,
      'amount is too large to represent exactly',
    );
  }

  return result;
}

/** Formats integer piasters as an exact 2 dp EGP decimal string. */
export function fromMinorUnits(minorUnits: number): string {
  if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
    throw new InvalidEgpAmountError(
      minorUnits,
      'expected a non-negative safe integer number of piasters',
    );
  }

  const value = BigInt(minorUnits);
  const whole = value / BigInt(EGP_MINOR_UNITS_PER_EGP);
  const fraction = value % BigInt(EGP_MINOR_UNITS_PER_EGP);

  return `${whole}.${fraction.toString().padStart(2, '0')}`;
}

/** Adds EGP decimal strings exactly and returns a normalized 2 dp string. */
export function addEgpAmounts(...amounts: readonly string[]): string {
  let total = 0n;

  for (const amount of amounts) {
    total += BigInt(toMinorUnits(amount));
  }

  const minorUnits = Number(total);
  if (!Number.isSafeInteger(minorUnits)) {
    throw new InvalidEgpAmountError(total, 'sum is too large to represent exactly');
  }

  return fromMinorUnits(minorUnits);
}
