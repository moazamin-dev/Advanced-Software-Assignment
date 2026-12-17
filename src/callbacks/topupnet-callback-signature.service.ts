import { verifyHmacSha256 } from '../biller-integration/shared/signing/hmac-signature';
import { InvalidTopUpNetSignatureError } from './topupnet-callback.contract';

/**
 * Verifies the TopUpNet X-Signature header as HMAC-SHA256 over the raw request
 * body. Comparison is constant-time via the shared signing utility.
 */
export class TopUpNetCallbackSignatureService {
  constructor(private readonly secret: string) {}

  verify(rawBody: string, signature: string | undefined): boolean {
    if (typeof rawBody !== 'string' || typeof signature !== 'string') {
      return false;
    }

    const normalized = signature.trim();
    if (normalized.length === 0) {
      return false;
    }

    return verifyHmacSha256(rawBody, this.secret, normalized);
  }

  assertValid(rawBody: string, signature: string | undefined): void {
    if (!this.verify(rawBody, signature)) {
      throw new InvalidTopUpNetSignatureError();
    }
  }
}
