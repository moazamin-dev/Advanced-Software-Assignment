import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { ErrorCode, InvalidCardError } from '@app/common/errors/errors';
import {
  IDEMPOTENT_ENDPOINT_KEY,
  IdempotencyInterceptor,
} from '@app/modules/idempotency/idempotency.interceptor';
import { IdempotencyService } from '@app/modules/idempotency/idempotency.service';
import {
  expectDomainError,
  FixedClock,
  InMemoryIdempotencyRepository,
} from '../../../support/test-support';

describe('IdempotencyService & IdempotencyInterceptor', () => {
  let clock: FixedClock;
  let repo: InMemoryIdempotencyRepository;
  let service: IdempotencyService;
  let interceptor: IdempotencyInterceptor;

  beforeEach(() => {
    clock = new FixedClock();
    repo = new InMemoryIdempotencyRepository();
    service = new IdempotencyService(repo, clock, 24);
    const reflector = {
      getAllAndOverride: jest.fn((key: string) =>
        key === IDEMPOTENT_ENDPOINT_KEY ? 'topups.card' : undefined,
      ),
    } as unknown as Reflector;
    interceptor = new IdempotencyInterceptor(service, reflector);
  });

  function createContext(key: string | undefined, body: unknown = { amount: '100.00' }) {
    const status = jest.fn();
    const res = { statusCode: 201, status };
    const req = {
      method: 'POST',
      path: '/topups/card',
      body,
      user: { accountId: '1' },
      header: (name: string) => (name.toLowerCase() === 'idempotency-key' ? key : undefined),
    };
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ExecutionContext;
    return { ctx, status };
  }

  it('rejects missing or invalid-length Idempotency-Key without running handler', async () => {
    const handler = { handle: jest.fn(() => of({ ok: true })) } as unknown as CallHandler;

    await expectDomainError(
      () => lastValueFrom(interceptor.intercept(createContext(undefined).ctx, handler)),
      ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
      400,
    );
    await expectDomainError(
      () => lastValueFrom(interceptor.intercept(createContext('short').ctx, handler)),
      ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
      400,
    );
    expect(handler.handle).not.toHaveBeenCalled();
  });

  it('reserves, completes, and replays cached 2xx response', async () => {
    const handle = jest.fn(() => of({ reference: 'topup:abc', amount: '100.00' }));
    const handler = { handle } as unknown as CallHandler;

    const first = await lastValueFrom(
      interceptor.intercept(createContext('idem-key-123456').ctx, handler),
    );
    const replayCtx = createContext('idem-key-123456');
    const second = await lastValueFrom(interceptor.intercept(replayCtx.ctx, handler));

    expect(first).toEqual({ reference: 'topup:abc', amount: '100.00' });
    expect(second).toEqual({ reference: 'topup:abc', amount: '100.00' });
    expect(handle).toHaveBeenCalledTimes(1);
    expect(replayCtx.status).toHaveBeenCalledWith(201);
  });

  it('caches 4xx rejections and replays them with original status without re-running handler', async () => {
    const handle = jest.fn(() => throwError(() => new InvalidCardError()));
    const handler = { handle } as unknown as CallHandler;

    await expectDomainError(
      () => lastValueFrom(interceptor.intercept(createContext('idem-key-4xx-1').ctx, handler)),
      ErrorCode.INVALID_CARD,
      400,
    );

    const replayCtx = createContext('idem-key-4xx-1');
    const replayed = await lastValueFrom(interceptor.intercept(replayCtx.ctx, handler));

    expect(replayCtx.status).toHaveBeenCalledWith(400);
    expect((replayed as { code: string }).code).toBe(ErrorCode.INVALID_CARD);
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('releases reservation on 5xx errors so retry can execute', async () => {
    let calls = 0;
    const handler = {
      handle: () => {
        calls += 1;
        if (calls === 1) {
          return throwError(() => new Error('Database timeout'));
        }
        return of({ ok: true });
      },
    } as unknown as CallHandler;

    await expect(
      lastValueFrom(interceptor.intercept(createContext('idem-key-5xx-1').ctx, handler)),
    ).rejects.toThrow(/Database timeout/);

    const retry = await lastValueFrom(
      interceptor.intercept(createContext('idem-key-5xx-1').ctx, handler),
    );
    expect(retry).toEqual({ ok: true });
    expect(calls).toBe(2);
  });

  it('returns 409 on payload mismatch and in-flight duplicate', async () => {
    await service.reserve({
      actorId: '1',
      endpoint: 'topups.card',
      key: 'idem-conflict-1',
      requestHash: 'hash-a',
    });

    const mismatch = await service.reserve({
      actorId: '1',
      endpoint: 'topups.card',
      key: 'idem-conflict-1',
      requestHash: 'hash-b',
    });
    const inFlight = await service.reserve({
      actorId: '1',
      endpoint: 'topups.card',
      key: 'idem-conflict-1',
      requestHash: 'hash-a',
    });

    expect(mismatch.state).toBe('MISMATCH');
    expect(inFlight.state).toBe('IN_FLIGHT');
  });

  it('treats expired keys as NEW and purges expired rows', async () => {
    const first = await service.reserve({
      actorId: '1',
      endpoint: 'topups.card',
      key: 'idem-expire-1',
      requestHash: 'hash-1',
    });
    expect(first.state).toBe('NEW');
    if (first.state === 'NEW') {
      await service.complete(first.id, 201, '{"ok":true}');
    }

    clock.advanceSeconds(25 * 3600);
    const second = await service.reserve({
      actorId: '1',
      endpoint: 'topups.card',
      key: 'idem-expire-1',
      requestHash: 'hash-1',
    });
    expect(second.state).toBe('NEW');

    clock.advanceSeconds(25 * 3600);
    const purged = await service.purgeExpired();
    expect(purged).toBe(1);
  });
});
