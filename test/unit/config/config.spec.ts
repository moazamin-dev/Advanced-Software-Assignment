import { configuration } from '@app/config/configuration';
import { validateEnv } from '@app/config/env.validation';

describe('Config & env validation', () => {
  const originalEnv = process.env;

  const validEnv = (): Record<string, string> => ({
    API_PORT: '3001',
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_NAME: 'paylink',
    DB_USER: 'paylink',
    DB_PASSWORD: 'strong_db_password',
    DB_SSL: 'false',
    DB_POOL_MAX: '10',
    JWT_ACCESS_SECRET: 'access_secret_value_1',
    JWT_REFRESH_SECRET: 'refresh_secret_value_2',
    JWT_ACCESS_TTL_SECONDS: '900',
    JWT_REFRESH_TTL_SECONDS: '2592000',
    CARD_TEST_PANS: '4111111111111111,5500000000000004',
    BILLER_CALLBACK_HMAC_SECRET: 'callback_hmac_secret_value_3',
    BUSINESS_TIMEZONE: 'Africa/Cairo',
  });

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('loads a complete environment', () => {
    const env = validEnv();
    validateEnv(env);
    Object.assign(process.env, env);

    const cfg = configuration();
    expect(cfg.port).toBe(3001);
    expect(cfg.jwt.accessTtlSeconds).toBe(900);
    expect(cfg.topups.testPans).toEqual(['4111111111111111', '5500000000000004']);
    expect(cfg.timezone).toBe('Africa/Cairo');
  });

  it('rejects missing required values', () => {
    const env = validEnv();
    delete env.DB_PASSWORD;
    expect(() => validateEnv(env)).toThrow(/DB_PASSWORD/);
  });

  it('rejects CHANGE_ME placeholders', () => {
    const env = validEnv();
    env.JWT_ACCESS_SECRET = 'CHANGE_ME';
    expect(() => validateEnv(env)).toThrow(/JWT_ACCESS_SECRET.*CHANGE_ME/);
  });

  it('rejects malformed values', () => {
    expect(() => validateEnv({ ...validEnv(), API_PORT: 'abc' })).toThrow(/API_PORT/);
    expect(() => validateEnv({ ...validEnv(), AUTH_OTP_TTL_SECONDS: '5' })).toThrow(
      /AUTH_OTP_TTL_SECONDS/,
    );
    expect(() => validateEnv({ ...validEnv(), CARD_TEST_PANS: '4111111111111111' })).toThrow(
      /CARD_TEST_PANS/,
    );
    expect(() => validateEnv({ ...validEnv(), BUSINESS_TIMEZONE: 'Invalid/Zone' })).toThrow(
      /BUSINESS_TIMEZONE/,
    );
  });
});
