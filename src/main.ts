import 'reflect-metadata';
import { join } from 'path';
import { existsSync } from 'fs';
import { ValidationError as ClassValidatorError, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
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

const SWAGGER_CSS = `
:root{--bg:#e8f4ff;--card:#fff;--tx:#1e2a5a;--mu:#5f6d9a;--ac:#00a37a;--acx:#fff;--ink:#1565d8;--inkx:#fff;--bd:#1e2a5a;--rd:#ef3e5c;--hl:#ffd93d;--sh:#ff8fab;--border:2px;--gap:14px;}
*,*::before,*::after{border-radius:0!important;box-sizing:border-box}
body,.swagger-ui{background:var(--bg)!important;color:var(--tx)!important;font:16px/1.5 Tahoma,"Segoe UI",Roboto,Arial,sans-serif!important}
.swagger-ui .topbar{background:var(--ink)!important;border-bottom:var(--border) solid var(--bd);box-shadow:0 4px 0 var(--sh)}
.swagger-ui .topbar .download-url-wrapper .select-label,.swagger-ui .topbar a,.swagger-ui .topbar span{color:var(--inkx)!important}
.swagger-ui .info{margin:20px 0}
.swagger-ui .info .title{color:var(--tx)!important;font-weight:800!important;border-inline-start:8px solid var(--ac);padding-inline-start:10px}
.swagger-ui .info .title small,.swagger-ui .info .title small pre{color:var(--inkx)!important;background:var(--ac)!important;border:var(--border) solid var(--bd);padding:4px 8px;font-weight:800}
.swagger-ui .info p,.swagger-ui .info li,.swagger-ui .markdown p,.swagger-ui .markdown li{color:var(--tx)!important}
.swagger-ui .scheme-container{background:var(--card)!important;border:var(--border) solid var(--bd);box-shadow:5px 5px 0 var(--sh);padding:var(--gap)}
.swagger-ui .btn,.swagger-ui button{font-weight:800!important;border:var(--border) solid var(--bd)!important;box-shadow:3px 3px 0 var(--bd);color:var(--tx)}
.swagger-ui .btn.authorize{background:var(--hl)!important;color:var(--tx)!important}
.swagger-ui .btn.execute{background:var(--ac)!important;color:var(--acx)!important;width:100%}
.swagger-ui .btn.cancel{background:#fff!important;color:var(--rd)!important;border-color:var(--rd)!important}
.swagger-ui .opblock-tag{color:var(--tx)!important;font-weight:800!important;border-bottom:var(--border) solid var(--bd)!important}
.swagger-ui .opblock{border:var(--border) solid var(--bd)!important;box-shadow:4px 4px 0 var(--sh);margin:0 0 12px;background:var(--card)!important}
.swagger-ui .opblock .opblock-summary{border:0!important}
.swagger-ui .opblock .opblock-summary-method{border-radius:0!important;font-weight:800!important;min-width:90px}
.swagger-ui .opblock.opblock-post .opblock-summary-method{background:var(--ac)!important}
.swagger-ui .opblock.opblock-get .opblock-summary-method{background:var(--ink)!important}
.swagger-ui .opblock.opblock-patch .opblock-summary-method,.swagger-ui .opblock.opblock-put .opblock-summary-method{background:var(--hl)!important;color:#1e2a5a!important}
.swagger-ui .opblock.opblock-delete .opblock-summary-method{background:var(--rd)!important}
.swagger-ui .opblock.opblock-post{background:#effff9!important}.swagger-ui .opblock.opblock-get{background:#eef5ff!important}
.swagger-ui .opblock.opblock-patch,.swagger-ui .opblock.opblock-put{background:#fffbe8!important}
.swagger-ui .opblock-description-wrapper p,.swagger-ui .opblock-external-docs-wrapper p,.swagger-ui .opblock-title_normal p,.swagger-ui .response-col_status,.swagger-ui .response-col_description,.swagger-ui table thead tr td,.swagger-ui table thead tr th,.swagger-ui .parameter__name,.swagger-ui .parameter__type,.swagger-ui label{color:var(--tx)!important}
.swagger-ui .parameter__name.required span,.swagger-ui .parameter__name.required::after{color:var(--rd)!important}
.swagger-ui input[type=text],.swagger-ui input[type=password],.swagger-ui input[type=search],.swagger-ui input[type=email],.swagger-ui input[type=file],.swagger-ui textarea,.swagger-ui select{background:var(--bg)!important;color:var(--tx)!important;border:var(--border) solid var(--bd)!important;font:inherit!important}
.swagger-ui .responses-inner,.swagger-ui .model-box,.swagger-ui section.models{background:var(--card)!important;border:var(--border) solid var(--bd)!important;box-shadow:4px 4px 0 var(--sh)}
.swagger-ui section.models h4{color:var(--tx)!important;font-weight:800!important}
.swagger-ui .model-title,.swagger-ui .prop-type,.swagger-ui .prop-format{color:var(--ink)!important}
.swagger-ui .prop .prop-type{color:var(--ac)!important;font-weight:700}
.swagger-ui .response-col_links{color:var(--mu)!important}
.swagger-ui .highlight-code,.swagger-ui .microlight,.swagger-ui pre.microlight{background:#1e2a5a!important;color:#e8f4ff!important;border:var(--border) solid var(--bd)!important}
.swagger-ui .copy-to-clipboard,.swagger-ui .download-contents{background:var(--hl)!important;color:var(--tx)!important}
.swagger-ui .dialog-ux .modal-ux{border:var(--border) solid var(--bd)!important;box-shadow:8px 8px 0 var(--sh);background:var(--card)!important}
.swagger-ui .dialog-ux .modal-ux-header{background:var(--ink)!important}
.swagger-ui .dialog-ux .modal-ux-header h3,.swagger-ui .dialog-ux .modal-ux-header .close-modal{color:var(--inkx)!important}
.swagger-ui .auth-wrapper .authorize.locked svg,.swagger-ui .auth-wrapper .authorize.unlocked svg{fill:var(--ac)!important}
.swagger-ui .filter .operation-filter-input{border:var(--border) solid var(--bd)!important}
.n{direction:ltr;unicode-bidi:isolate;display:inline-block}
`;

export function setupSwagger(app: Parameters<typeof SwaggerModule.setup>[1]): void {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs-json',
    customSiteTitle: 'PayLink API',
    customCss: SWAGGER_CSS,
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'list',
      defaultModelsExpandDepth: 1,
      filter: true,
    },
  });
}
async function bootstrap(): Promise<void> {
  // rawBody enables HMAC verification for TopUpNet callbacks (FR-14).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const publicDir = [join(__dirname, 'public'), join(process.cwd(), 'src', 'public')].find((p) => existsSync(join(p, 'index.html')));
  if (publicDir) {
    app.useStaticAssets(publicDir, { prefix: '/', index: false });
    // Friendly UI at root for humans; keep API JSON at GET / for programmatic clients.
    const http = app.getHttpAdapter().getInstance();
    http.get('/', (req: any, res: any, next: () => void) => {
      if (String(req.headers?.accept || '').includes('text/html')) {
        return res.sendFile(join(publicDir, 'index.html'));
      }
      return next();
    });
    http.get('/app', (_req: any, res: any) => res.sendFile(join(publicDir, 'index.html')));
  }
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
