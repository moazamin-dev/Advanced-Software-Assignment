import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import type { AuthenticatedActor } from '../../common/contracts/views';
import {
  IdempotencyInFlightError,
  IdempotencyKeyMismatchError,
  IdempotencyKeyRequiredError,
  mapExceptionToErrorResponse,
} from '../../common/errors/errors';
import { serializeValue } from '../../common/http/serialization.interceptor';
import {
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_KEY_MIN_LENGTH,
} from './idempotency.constants';
import { IdempotencyService } from './idempotency.service';

export const IDEMPOTENT_ENDPOINT_KEY = 'idempotentEndpoint';

export const Idempotent = (endpoint: string): MethodDecorator =>
  SetMetadata(IDEMPOTENT_ENDPOINT_KEY, endpoint);

interface RequestWithActor {
  method: string;
  path: string;
  body: unknown;
  user?: AuthenticatedActor;
  header(name: string): string | undefined;
}

interface HttpResponse {
  statusCode: number;
  status(code: number): unknown;
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly service: IdempotencyService,
    private readonly reflector: Reflector,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const endpoint = this.reflector.getAllAndOverride<string | undefined>(
      IDEMPOTENT_ENDPOINT_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );

    if (!endpoint) {
      return next.handle();
    }

    const http = ctx.switchToHttp();
    const req = http.getRequest<RequestWithActor>();
    const res = http.getResponse<HttpResponse>();

    const rawKey = req.header(IDEMPOTENCY_HEADER)?.trim();
    if (
      !rawKey ||
      rawKey.length < IDEMPOTENCY_KEY_MIN_LENGTH ||
      rawKey.length > IDEMPOTENCY_KEY_MAX_LENGTH
    ) {
      return throwError(() => new IdempotencyKeyRequiredError());
    }

    const actorId = req.user?.accountId;
    if (!actorId) {
      return throwError(() => new IdempotencyKeyRequiredError('Authenticated actor required'));
    }

    const requestHash = hashRequest(req.method, req.path, req.body);

    return from(
      this.service.reserve({
        actorId,
        endpoint,
        key: rawKey,
        requestHash,
      }),
    ).pipe(
      mergeMap((reservation) => {
        if (reservation.state === 'MISMATCH') {
          return throwError(() => new IdempotencyKeyMismatchError());
        }
        if (reservation.state === 'IN_FLIGHT') {
          return throwError(() => new IdempotencyInFlightError());
        }
        if (reservation.state === 'REPLAY') {
          res.status(reservation.responseCode);
          return of(JSON.parse(reservation.responseBody) as unknown);
        }

        return next.handle().pipe(
          mergeMap((data) => {
            const statusCode = res.statusCode || 200;
            const serialized = JSON.stringify(serializeValue(data));
            return from(
              this.service
                .complete(reservation.id, statusCode, serialized)
                .catch(async () => {
                  await this.service.release(reservation.id).catch(() => undefined);
                })
                .then(() => data),
            );
          }),
          catchError((err: unknown) => {
            const mapped = mapExceptionToErrorResponse(err);
            const isClientRejection = mapped.statusCode >= 400 && mapped.statusCode < 500;
            const cleanup = isClientRejection
              ? this.service
                  .complete(reservation.id, mapped.statusCode, JSON.stringify(mapped))
                  .catch(() => undefined)
              : this.service.release(reservation.id).catch(() => undefined);

            return from(cleanup).pipe(mergeMap(() => throwError(() => err)));
          }),
        );
      }),
    );
  }
}

function hashRequest(method: string, path: string, body: unknown): string {
  const payload = `${method.toUpperCase()}:${path}:${canonicalJson(body)}`;
  return createHash('sha256').update(payload).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const entries = keys.map(
    (k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`,
  );
  return `{${entries.join(',')}}`;
}
