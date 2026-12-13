import { Injectable } from '@nestjs/common';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';
import { SCRYPT_PARAMS } from './auth.constants';

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(plain: string, encoded: string): Promise<boolean>;
  needsRehash(encoded: string): boolean;
}

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

@Injectable()
export class ScryptPasswordHasher implements PasswordHasher {
  constructor(
    private readonly params: { N: number; r: number; p: number; keyLength: number } = {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
      keyLength: SCRYPT_PARAMS.keyLength,
    },
  ) {}

  async hash(plain: string): Promise<string> {
    const salt = randomBytes(SCRYPT_PARAMS.saltLength);
    const derived = await scryptAsync(plain, salt, this.params.keyLength, {
      N: this.params.N,
      r: this.params.r,
      p: this.params.p,
    });
    return [
      'scrypt',
      String(this.params.N),
      String(this.params.r),
      String(this.params.p),
      salt.toString('base64url'),
      derived.toString('base64url'),
    ].join('$');
  }

  async verify(plain: string, encoded: string): Promise<boolean> {
    const parts = encoded.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }

    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
      return false;
    }

    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }

    const derived = await scryptAsync(plain, salt, expected.length, { N, r, p });
    if (derived.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(derived, expected);
  }

  needsRehash(encoded: string): boolean {
    const parts = encoded.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return true;
    }
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    const keyLength = Buffer.from(parts[5], 'base64url').length;
    return (
      N !== this.params.N ||
      r !== this.params.r ||
      p !== this.params.p ||
      keyLength !== this.params.keyLength
    );
  }
}
