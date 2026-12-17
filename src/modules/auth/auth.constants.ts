export const OTP_PURPOSE_REGISTRATION = 'REGISTRATION';

export const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keyLength: 64,
  saltLength: 16,
} as const;

export const DEFAULT_AUTH_SETTINGS = {
  otpTtlSeconds: 300,
  otpLength: 6,
  otpMaxAttempts: 5,
  otpResendSeconds: 60,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  passwordMinLength: 8,
  passwordMaxLength: 72,
} as const;

export const JWT_ACCESS_CLAIM_KEYS = {
  sub: 'sub',
  role: 'role',
  jti: 'jti',
  ver: 'ver',
  iss: 'iss',
  aud: 'aud',
} as const;
