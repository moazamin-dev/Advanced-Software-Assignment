import { createHmac, timingSafeEqual } from 'node:crypto';

const SHA256_HEX_LENGTH = 64;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

/**
 * Signs a payload with HMAC-SHA256 and returns lowercase hex.
 * The same payload and secret always produce the same signature.
 */
export function signHmacSha256(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

/**
 * Verifies a hex HMAC-SHA256 signature in constant time. Malformed signatures
 * are rejected without ever comparing buffers of different lengths.
 */
export function verifyHmacSha256(
  payload: string,
  secret: string,
  signature: string,
): boolean {
  if (
    typeof signature !== 'string' ||
    signature.length !== SHA256_HEX_LENGTH ||
    !SHA256_HEX_PATTERN.test(signature)
  ) {
    return false;
  }

  const expected = Buffer.from(signHmacSha256(payload, secret), 'hex');
  const provided = Buffer.from(signature, 'hex');

  return timingSafeEqual(expected, provided);
}
