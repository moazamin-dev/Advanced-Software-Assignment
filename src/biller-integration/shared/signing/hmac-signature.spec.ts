import { signHmacSha256, verifyHmacSha256 } from './hmac-signature';

describe('HMAC-SHA256 signature', () => {
  const secret = 'super-secret';
  const payload = '{"amount":"100.00","currency":"EGP"}';

  it('matches the published HMAC-SHA256 test vector', () => {
    expect(
      signHmacSha256('The quick brown fox jumps over the lazy dog', 'key'),
    ).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });

  it('is deterministic and returns lowercase hex', () => {
    const first = signHmacSha256(payload, secret);

    expect(first).toBe(signHmacSha256(payload, secret));
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when the payload or the secret changes', () => {
    const base = signHmacSha256(payload, secret);

    expect(signHmacSha256(`${payload} `, secret)).not.toBe(base);
    expect(signHmacSha256(payload, `${secret}x`)).not.toBe(base);
  });

  it('verifies a genuine signature', () => {
    const signature = signHmacSha256(payload, secret);

    expect(verifyHmacSha256(payload, secret, signature)).toBe(true);
  });

  it('rejects tampered, malformed, or wrong-secret signatures', () => {
    const signature = signHmacSha256(payload, secret);
    const tampered =
      (signature[0] === '0' ? '1' : '0') + signature.slice(1);

    expect(verifyHmacSha256(payload, secret, tampered)).toBe(false);
    expect(verifyHmacSha256(payload, 'other-secret', signature)).toBe(false);
    expect(verifyHmacSha256(payload, secret, 'not-hex')).toBe(false);
    expect(verifyHmacSha256(payload, secret, '')).toBe(false);
  });
});
