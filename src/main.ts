import 'reflect-metadata';
import { ValidationError as ClassValidatorError, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ValidationError } from './common/errors/errors';
import { NoStoreInterceptor } from './common/http/no-store.interceptor';
import { SerializationInterceptor } from './common/http/serialization.interceptor';
import { PAYLINK_BEARER_AUTH } from './common/swagger/api-paylink-endpoint';

function flattenValidationErrors(
  errors: ClassValidatorError[],
  parentPath = '',
): { field: string; message: string }[] {
  const details: { field: string; message: string }[] = [];
  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        details.push({ field, message });
      }
    }
    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }
  return details;
}

export function buildOpenApiDocument(app: Parameters<typeof SwaggerModule.createDocument>[0]) {
  const config = new DocumentBuilder()
    .setTitle('PayLink API')
    .setVersion(process.env.npm_package_version ?? '0.1.0')
    .setDescription(
      [
        'PayLink backend API (accounts, wallets, quotes, payments, reconciliation, and admin operations).',
        '',
        'Business rules reflected by the API:',
        '- Money values use EGP with exact decimal semantics (no floating-point rounding in domain logic).',
        '- Business dates are calculated in Africa/Cairo (Cairo business date / Cairo day).',
        '- Authentication uses bearer JWT access tokens; role-based authorization applies to protected routes.',
        '- TopUpNet callback flow is asynchronous: a payment may return UNKNOWN/FUNDS_HELD, TopUpNet later calls the callback, and settlement reconciliation can resolve unknown outcomes.',
        '- Callback integrity uses the raw request body and HMAC-SHA256 signature (X-Signature).',
      ].join('\n'),
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'JWT access token. Paste only the token value - Swagger adds the "Bearer " prefix. Tokens are invalidated when JWT_ACCESS_SECRET changes, so log in again and re-authorize after a secret rotation.',
      },
      PAYLINK_BEARER_AUTH,
    )
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(app: Parameters<typeof SwaggerModule.setup>[1]): void {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs-json',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
    },
  });
}

function isLocalUiOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

async function bootstrap(): Promise<void> {
  // rawBody enables HMAC verification for TopUpNet callbacks (FR-14).
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // The dependency-free demo UI (ui/) is served from a separate local origin.
  // Allow localhost origins by default; extra origins can be listed in CORS_ORIGINS.
  const extraCorsOrigins = new Set(
    (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin || extraCorsOrigins.has(origin) || isLocalUiOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  });
  // Dynamic/authenticated responses must never be revalidated from a stale ETag.
  // Swagger UI was serving a cached `[]` for GET /admin/promotions after data changed.
  app.getHttpAdapter().getInstance().disable?.('etag');
  app.getHttpAdapter().getInstance().set?.('etag', false);
  app.enableShutdownHooks();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        new ValidationError('Request validation failed', {
          errors: flattenValidationErrors(errors),
        }),
    }),
  );
  app.useGlobalInterceptors(new NoStoreInterceptor(), new SerializationInterceptor());
  setupSwagger(app);
  const config = app.get(ConfigService);
  const port = config.get<number>('port', 3000);
  await app.listen(port);
}

if (require.main === module) {
  void bootstrap();
}
