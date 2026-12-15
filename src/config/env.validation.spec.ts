import { envValidationSchema } from './env.validation';

const validEnv = {
  DB_PASSWORD: 'real-password',
  JWT_SECRET: 'real-jwt-secret',
  BILLER_CALLBACK_HMAC_SECRET: 'real-hmac-secret',
};

describe('env validation (fail-fast secrets)', () => {
  it('accepts real secrets and applies defaults', () => {
    const { error, value } = envValidationSchema.validate(validEnv, { abortEarly: false });
    expect(error).toBeUndefined();
    expect(value.PORT).toBe(3000);
    expect(value.DB_HOST).toBe('localhost');
  });

  it.each(['DB_PASSWORD', 'JWT_SECRET', 'BILLER_CALLBACK_HMAC_SECRET'])('rejects CHANGE_ME for %s', (key) => {
    const result = envValidationSchema.validate({ ...validEnv, [key]: 'CHANGE_ME' }, { abortEarly: false });
    expect(result.error).toBeDefined();
  });

  it('rejects missing secrets', () => {
    const result = envValidationSchema.validate({}, { abortEarly: false });
    expect(result.error).toBeDefined();
  });
});
