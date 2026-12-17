import {
  assertPaylinkReference,
  InvalidPaylinkReferenceError,
  isValidPaylinkReference,
} from './paylink-reference';

describe('PayLink reference', () => {
  it('accepts a non-blank reference and normalizes surrounding space', () => {
    expect(assertPaylinkReference('  PL-2026-0001  ')).toBe('PL-2026-0001');
    expect(isValidPaylinkReference('PL-2026-0001')).toBe(true);
  });

  it.each(['', '   ', '\n\t'])('rejects blank reference %p', (reference) => {
    expect(() => assertPaylinkReference(reference)).toThrow(
      InvalidPaylinkReferenceError,
    );
    expect(isValidPaylinkReference(reference)).toBe(false);
  });

  it('rejects non-string values defensively', () => {
    const missing = undefined as unknown as string;

    expect(() => assertPaylinkReference(missing)).toThrow(
      InvalidPaylinkReferenceError,
    );
    expect(isValidPaylinkReference(missing)).toBe(false);
  });
});
