/**
 * PayLink payment references identify a payment across the API, billers and
 * support tooling. They must never be empty or whitespace-only.
 */

/** Raised when a PayLink reference is missing or blank. */
export class InvalidPaylinkReferenceError extends Error {
  constructor(readonly reference: unknown) {
    super('paylinkReference must be a non-empty string');
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Trims a reference and rejects non-strings, empty strings and blanks. */
export function normalizePaylinkReference(reference: string): string {
  if (typeof reference !== 'string') {
    throw new InvalidPaylinkReferenceError(reference);
  }

  const normalized = reference.trim();
  if (normalized.length === 0) {
    throw new InvalidPaylinkReferenceError(reference);
  }

  return normalized;
}

/** Returns the normalized reference or throws a typed error. */
export function assertPaylinkReference(reference: string): string {
  return normalizePaylinkReference(reference);
}

/** Non-throwing guard for request validation and branching. */
export function isValidPaylinkReference(reference: string): boolean {
  try {
    normalizePaylinkReference(reference);
    return true;
  } catch {
    return false;
  }
}
