import * as Joi from 'joi';

const REQUIRED_NON_EMPTY = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'CARD_TEST_PANS',
  'BILLER_CALLBACK_HMAC_SECRET',
] as const;

const SECRET_KEYS = [
  'DB_PASSWORD',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'BILLER_CALLBACK_HMAC_SECRET',
  'INITIAL_ADMIN_PASSWORD',
] as const;

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function assertIntInRange(
  raw: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fallback?: number,
): void {
  const str = asString(raw[key]);
  if (!str) {
    if (fallback !== undefined) {
      return;
    }
    throw new Error(`Missing required environment variable: ${key}`);
  }
  if (!/^\d+$/.test(str)) {
    throw new Error(`Environment variable ${key} must be a positive integer`);
  }
  const num = Number.parseInt(str, 10);
  if (num < min || num > max) {
    throw new Error(`Environment variable ${key} must be between ${min} and ${max}`);
  }
}

function assertValidTimezone(tz: string): void {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
  } catch {
    throw new Error(`Invalid BUSINESS_TIMEZONE: ${tz}`);
  }
}

export function validateEnv(raw: Record<string, unknown>): Record<string, unknown> {
  for (const key of REQUIRED_NON_EMPTY) {
    const val = asString(raw[key]);
    if (!val) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  for (const key of SECRET_KEYS) {
    const val = asString(raw[key]);
    if (val === 'CHANGE_ME') {
      throw new Error(`Environment variable ${key} must not be set to placeholder CHANGE_ME`);
    }
  }

  assertIntInRange(raw, 'API_PORT', 1, 65535, 3000);
  assertIntInRange(raw, 'DB_PORT', 1, 65535);
  assertIntInRange(raw, 'DB_POOL_MAX', 1, 200, 10);
  assertIntInRange(raw, 'JWT_ACCESS_TTL_SECONDS', 60, 86400, 900);
  assertIntInRange(raw, 'JWT_REFRESH_TTL_SECONDS', 300, 31536000, 2592000);
  assertIntInRange(raw, 'AUTH_OTP_TTL_SECONDS', 30, 3600, 300);
  assertIntInRange(raw, 'AUTH_OTP_LENGTH', 4, 10, 6);
  assertIntInRange(raw, 'AUTH_OTP_MAX_ATTEMPTS', 1, 10, 5);
  assertIntInRange(raw, 'AUTH_OTP_RESEND_SECONDS', 10, 600, 60);
  assertIntInRange(raw, 'AUTH_MAX_FAILED_LOGINS', 1, 20, 5);
  assertIntInRange(raw, 'AUTH_LOCKOUT_MINUTES', 1, 1440, 15);
  assertIntInRange(raw, 'IDEMPOTENCY_TTL_HOURS', 1, 720, 24);

  const pans = asString(raw.CARD_TEST_PANS)
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (pans.length < 2) {
    throw new Error('CARD_TEST_PANS must contain at least two comma-separated test PANs');
  }
  for (const pan of pans) {
    if (!/^\d{12,19}$/.test(pan)) {
      throw new Error('CARD_TEST_PANS entries must be 12 to 19 digits');
    }
  }

  const tz = asString(raw.BUSINESS_TIMEZONE) || 'Africa/Cairo';
  assertValidTimezone(tz);

  return raw;
}

/**
 * Legacy Joi schema retained for the billing/payments slice fail-fast tests.
 * Application startup uses `validateEnv` above with `ConfigModule.validate`.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().integer().default(3000),

  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().integer().default(5432),
  DB_USER: Joi.string().default('paylink'),
  DB_PASSWORD: Joi.string()
    .required()
    .not('CHANGE_ME')
    .messages({ 'any.invalid': 'DB_PASSWORD must be set (not CHANGE_ME)' }),
  DB_NAME: Joi.string().default('paylink'),

  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().integer().default(6379),

  JWT_SECRET: Joi.string()
    .required()
    .not('CHANGE_ME')
    .messages({ 'any.invalid': 'JWT_SECRET must be set (not CHANGE_ME)' }),
  BILLER_CALLBACK_HMAC_SECRET: Joi.string()
    .required()
    .not('CHANGE_ME')
    .messages({ 'any.invalid': 'BILLER_CALLBACK_HMAC_SECRET must be set (not CHANGE_ME)' }),

  // Optional integration keys for later phases
  ELECTROCO_BASE_URL: Joi.string().allow('').default(''),
  ELECTROCO_API_KEY: Joi.string().allow('').default(''),
  AQUACO_WSDL_URL: Joi.string().allow('').default(''),
  TOPUPNET_BASE_URL: Joi.string().allow('').default(''),
  TOPUPNET_API_KEY: Joi.string().allow('').default(''),
  SMS_PROVIDER_API_KEY: Joi.string().allow('').default(''),
  PUSH_PROVIDER_API_KEY: Joi.string().allow('').default(''),
});
