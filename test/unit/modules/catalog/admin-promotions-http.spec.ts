import { CanActivate, Controller, ExecutionContext, Get, INestApplication, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NoStoreInterceptor } from '@app/common/http/no-store.interceptor';
import { SerializationInterceptor } from '@app/common/http/serialization.interceptor';

class AllowGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ user?: unknown }>();
    req.user = { accountId: '4', role: 'ADMIN', tokenVersion: 0 };
    return true;
  }
}

@Controller('admin/promotions')
class TestAdminPromotionsController {
  @Get()
  list() {
    return [
      {
        id: '1',
        billerId: '1',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        isActive: true,
        createdBy: '4',
        createdAt: '2026-12-18T15:38:58.386Z',
      },
    ];
  }
}

@Module({
  controllers: [TestAdminPromotionsController],
  providers: [{ provide: APP_GUARD, useClass: AllowGuard }],
})
class TestAppModule {}

describe('GET /admin/promotions HTTP caching headers', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(TestAppModule, { logger: false });
    app.getHttpAdapter().getInstance().disable?.('etag');
    app.getHttpAdapter().getInstance().set?.('etag', false);
    app.useGlobalInterceptors(new NoStoreInterceptor(), new SerializationInterceptor());
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns promotion data with no-store headers and no etag', async () => {
    const res = await fetch(`${baseUrl}/admin/promotions`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store, no-cache, must-revalidate, proxy-revalidate');
    expect(res.headers.get('pragma')).toBe('no-cache');
    expect(res.headers.get('expires')).toBe('0');
    expect(res.headers.get('surrogate-control')).toBe('no-store');
    expect(res.headers.get('etag')).toBeNull();
    expect(body).toContain('"billerId":"1"');
    expect(body).toContain('"isActive":true');
  });
});
