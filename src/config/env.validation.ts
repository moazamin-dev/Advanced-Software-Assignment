import * as Joi from 'joi';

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
