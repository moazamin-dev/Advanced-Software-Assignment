import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';

interface ResponseWithHeader {
  setHeader(name: string, value: string): void;
  header?(name: string, value: string): void;
}

/**
 * Prevents browsers/proxies (and Swagger UI) from serving stale authenticated or
 * dynamic API responses. The API has no cacheable GET resources, and reusing an
 * ETag/body for an admin endpoint hid fresh data behind a 200-from-cache.
 */
@Injectable()
export class NoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<ResponseWithHeader | undefined>();
    if (response) {
      const setHeader =
        typeof response.setHeader === 'function'
          ? response.setHeader.bind(response)
          : typeof response.header === 'function'
            ? response.header.bind(response)
            : undefined;
      setHeader?.('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      setHeader?.('Pragma', 'no-cache');
      setHeader?.('Expires', '0');
      setHeader?.('Surrogate-Control', 'no-store');
    }
    return next.handle();
  }
}
