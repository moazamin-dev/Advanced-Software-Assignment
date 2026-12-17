import { signHmacSha256 } from '../biller-integration/shared/signing/hmac-signature';
import { InvalidTopUpNetSignatureError } from './topupnet-callback.contract';
import { TopUpNetCallbackSignatureService } from './topupnet-callback-signature.service';

describe('TopUpNetCallbackSignatureService', () => {
  const secret = 'topupnet-callback-secret';
  const rawBody =
    '{"paylinkReference":"PL-2026-0000003","status":"SUCCESS"}';
  const service = new TopUpNetCallbackSignatureService(secret);
  const validSignature = signHmacSha256(rawBody, secret);

  it('accepts a valid hex signature', () => {
    expect(service.verify(rawBody, validSignature)).toBe(true);
    expect(() => service.assertValid(rawBody, validSignature)).not.toThrow();
  });

  it.each([undefined, '', '   ', 'not-hex', 'abc123', 'f'.repeat(63)])(
    'rejects missing, blank, or malformed signature %p',
    (signature) => {
      expect(service.verify(rawBody, signature)).toBe(false);
      expect(() => service.assertValid(rawBody, signature)).toThrow(
        InvalidTopUpNetSignatureError,
      );
    },
  );

  it('rejects a well-formed signature for a different body or secret', () => {
    expect(
      service.verify(`${rawBody} `, validSignature),
    ).toBe(false);
    expect(
      service.verify(rawBody, signHmacSha256(rawBody, 'other-secret')),
    ).toBe(false);
  });

  it('does not leak the secret or supplied signature in the error', () => {
    const wrongSignature = signHmacSha256(rawBody, 'other-secret');

    try {
      service.assertValid(rawBody, wrongSignature);
      throw new Error('expected verification to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTopUpNetSignatureError);
      const message = (error as Error).message;
      expect(message).not.toContain(secret);
      expect(message).not.toContain(wrongSignature);
    }
  });
});
