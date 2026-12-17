import {
  IDEMPOTENCY_TTL_MS,
  buildIdempotencyKeyRecord,
  compositeIdempotencyKey,
  evaluateIdempotency,
  hashRequestPayload,
} from './idempotency';

describe('Payment idempotency (FR-10)', () => {
  const createdAt = new Date('2026-12-15T10:00:00Z');
  const incoming = buildIdempotencyKeyRecord({
    actorId: 'customer-1',
    endpoint: '/payments',
    key: 'K1',
    requestHash: hashRequestPayload({ quoteId: 'q1', amount: '100.00' }),
    createdAt,
  });

  it('scopes keys by actor, endpoint and key', () => {
    expect(compositeIdempotencyKey(incoming)).toBe(JSON.stringify(['customer-1', '/payments', 'K1']));
    expect(
      compositeIdempotencyKey({ actorId: 'customer-2', endpoint: '/payments', key: 'K1' }),
    ).not.toBe(compositeIdempotencyKey(incoming));
    expect(
      compositeIdempotencyKey({ actorId: 'customer-1', endpoint: '/topups', key: 'K1' }),
    ).not.toBe(compositeIdempotencyKey(incoming));
  });

  it('hashes payloads independently of object key order', () => {
    expect(hashRequestPayload({ a: '1', b: { c: '2', d: '3' } })).toBe(
      hashRequestPayload({ b: { d: '3', c: '2' }, a: '1' }),
    );
    expect(hashRequestPayload({ quoteId: 'q1' })).not.toBe(hashRequestPayload({ quoteId: 'q2' }));
  });

  it('treats a new key as a new request', () => {
    expect(evaluateIdempotency(null, incoming, createdAt).outcome).toBe('NEW');
  });

  it('replays a cached non-in-flight result', () => {
    const cached = { ...incoming, status: 'COMPLETED' as const, responseCode: 200, responseBody: '{"status":"COMPLETED"}' };
    expect(evaluateIdempotency(cached, incoming, new Date(createdAt.getTime() + 1000))).toEqual({
      outcome: 'REPLAY',
      record: cached,
    });
  });

  it('conflicts on different payloads and in-flight duplicates', () => {
    const different = { ...incoming, requestHash: hashRequestPayload({ quoteId: 'q2' }) };
    const completed = { ...incoming, status: 'COMPLETED' as const };

    expect(evaluateIdempotency(completed, different, createdAt).reason).toMatch(/different payload/);
    expect(evaluateIdempotency(incoming, incoming, createdAt)).toMatchObject({
      outcome: 'CONFLICT',
      reason: 'idempotency key is still in flight',
    });
  });

  it('expires keys after 24 hours', () => {
    const completed = { ...incoming, status: 'REJECTED' as const };
    expect(evaluateIdempotency(completed, incoming, new Date(createdAt.getTime() + IDEMPOTENCY_TTL_MS - 1)).outcome).toBe('REPLAY');
    expect(evaluateIdempotency(completed, incoming, new Date(createdAt.getTime() + IDEMPOTENCY_TTL_MS + 1)).outcome).toBe('NEW');
  });
});
