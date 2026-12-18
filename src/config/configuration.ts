export interface AppConfig {
  port: number;
  db: {
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
    ssl: boolean;
    poolMax: number;
  };
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessTtlSeconds: number;
    refreshTtlSeconds: number;
    issuer: string;
    audience: string;
  };
  auth: {
    otpTtlSeconds: number;
    otpLength: number;
    otpMaxAttempts: number;
    otpResendSeconds: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
    passwordMinLength: number;
    passwordMaxLength: number;
  };
  topups: {
    testPans: string[];
    idempotencyTtlHours: number;
  };
  redis: {
    host: string;
    port: number;
  };
  billerCallback: {
    hmacSecret: string;
  };
  billerIntegration: {
    requestTimeoutMs: number;
    electroco: { baseUrl: string; hmacSecret: string };
    aquaco: { baseUrl: string };
    topupnet: { baseUrl: string };
    netco: { enabled: boolean };
  };
  timezone: string;
  bootstrapAdmin: {
    mobile: string;
    password: string;
    fullName: string;
  } | null;
}

function parseIntEnv(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  return Number.parseInt(value, 10);
}

export function configuration(): AppConfig {
  const adminMobile = process.env.INITIAL_ADMIN_MOBILE?.trim();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim();
  const adminName = process.env.INITIAL_ADMIN_NAME?.trim();

  const bootstrapAdmin =
    adminMobile && adminPassword && adminName
      ? { mobile: adminMobile, password: adminPassword, fullName: adminName }
      : null;

  return {
    port: parseIntEnv(process.env.API_PORT, 3000),
    db: {
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: parseIntEnv(process.env.DB_PORT, 5432),
      name: process.env.DB_NAME ?? 'paylink',
      user: process.env.DB_USER ?? 'paylink',
      password: process.env.DB_PASSWORD ?? '',
      ssl: process.env.DB_SSL === 'true',
      poolMax: parseIntEnv(process.env.DB_POOL_MAX, 10),
    },
    jwt: {
      accessSecret: process.env.JWT_ACCESS_SECRET ?? '',
      refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
      accessTtlSeconds: parseIntEnv(process.env.JWT_ACCESS_TTL_SECONDS, 900),
      refreshTtlSeconds: parseIntEnv(process.env.JWT_REFRESH_TTL_SECONDS, 2592000),
      issuer: process.env.JWT_ISSUER?.trim() || 'paylink',
      audience: process.env.JWT_AUDIENCE?.trim() || 'paylink-api',
    },
    auth: {
      otpTtlSeconds: parseIntEnv(process.env.AUTH_OTP_TTL_SECONDS, 300),
      otpLength: parseIntEnv(process.env.AUTH_OTP_LENGTH, 6),
      otpMaxAttempts: parseIntEnv(process.env.AUTH_OTP_MAX_ATTEMPTS, 5),
      otpResendSeconds: parseIntEnv(process.env.AUTH_OTP_RESEND_SECONDS, 60),
      maxFailedLogins: parseIntEnv(process.env.AUTH_MAX_FAILED_LOGINS, 5),
      lockoutMinutes: parseIntEnv(process.env.AUTH_LOCKOUT_MINUTES, 15),
      passwordMinLength: 8,
      passwordMaxLength: 72,
    },
    topups: {
      testPans: (process.env.CARD_TEST_PANS ?? '')
        .split(',')
        .map((pan) => pan.trim())
        .filter((pan) => pan.length > 0),
      idempotencyTtlHours: parseIntEnv(process.env.IDEMPOTENCY_TTL_HOURS, 24),
    },
    redis: {
      host: process.env.REDIS_HOST?.trim() || '127.0.0.1',
      port: parseIntEnv(process.env.REDIS_PORT, 6379),
    },
    billerCallback: {
      hmacSecret:
        process.env.BILLER_CALLBACK_HMAC_SECRET ??
        process.env.TOPUPNET_CALLBACK_HMAC_SECRET ??
        '',
    },
    billerIntegration: {
      requestTimeoutMs: parseIntEnv(process.env.BILLER_REQUEST_TIMEOUT_MS, 10_000),
      electroco: {
        baseUrl: process.env.ELECTROCO_BASE_URL?.trim() || '',
        hmacSecret:
          process.env.ELECTROCO_HMAC_SECRET?.trim() ||
          process.env.BILLER_CALLBACK_HMAC_SECRET ||
          '',
      },
      aquaco: {
        baseUrl:
          process.env.AQUACO_BASE_URL?.trim() ||
          (process.env.AQUACO_WSDL_URL?.trim() ?? '').replace(/\/wsdl\/?$/i, '') ||
          '',
      },
      topupnet: {
        baseUrl: process.env.TOPUPNET_BASE_URL?.trim() || '',
      },
      netco: {
        enabled: (process.env.NETCO_BATCH_ENABLED ?? '').trim().toLowerCase() === 'true',
      },
    },
    timezone: process.env.BUSINESS_TIMEZONE?.trim() || 'Africa/Cairo',
    bootstrapAdmin,
  };
}
