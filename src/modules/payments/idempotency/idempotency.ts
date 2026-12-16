import { createHash } from 'crypto';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const PAYMENTS_ENDPOINT = '/payments';

export type IdempotencyStatus =
  | 'IN_FLIGHT'
  | 'COMPLETED'
  | 'FAILED'
  | 'UNKNOWN'
  | 'REJECTED'
  | 'REFUNDED'
  | 'FUNDS_HELD';

export interface IdempotencyKeyRecord {
  readonly actorId: string;
  readonly endpoint: string;
  readonly key: string;
  readonly requestHash: string;
  readonly status: IdempotencyStatus;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly responseCode?: number;
  readonly responseBody?: string;
}

export interface IdempotencyScope {
  readonly actorId: string;
  readonly endpoint: string;
  readonly key: string;
}

export type IdempotencyOutcome = 'NEW' | 'REPLAY' | 'CONFLICT';

export interface IdempotencyEvaluation {
  readonly outcome: IdempotencyOutcome;
  readonly reason?: string;
  readonly record?: IdempotencyKeyRecord;
}

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(record[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? String(value);
}

/** Stable SHA-256 of the canonical request payload. Key order does not affect the hash. */
export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256').update(stableSerialize(payload)).digest('hex');
}

/** Composite scope is (actorId, endpoint, key), never just the raw key. */
export function compositeIdempotencyKey(scope: IdempotencyScope): string {
  return JSON.stringify([scope.actorId, scope.endpoint, scope.key]);
}

export function buildIdempotencyKeyRecord(params: {
  actorId: string;
  endpoint: string;
  key: string;
  requestHash: string;
  createdAt: Date;
}): IdempotencyKeyRecord {
  return {
    actorId: params.actorId,
    endpoint: params.endpoint,
    key: params.key,
    requestHash: params.requestHash,
    status: 'IN_FLIGHT',
    createdAt: params.createdAt,
    expiresAt: new Date(params.createdAt.getTime() + IDEMPOTENCY_TTL_MS),
  };
}

export function isIdempotencyExpired(record: IdempotencyKeyRecord, now: Date): boolean {
  return now.getTime() > record.expiresAt.getTime();
}

export function evaluateIdempotency(
  existing: IdempotencyKeyRecord | null,
  incoming: IdempotencyKeyRecord,
  now: Date,
): IdempotencyEvaluation {
  if (!existing) return { outcome: 'NEW' };
  if (isIdempotencyExpired(existing, now)) return { outcome: 'NEW' };

  if (
    compositeIdempotencyKey(existing) !== compositeIdempotencyKey(incoming)
  ) {
    return { outcome: 'CONFLICT', reason: 'idempotency key scope mismatch' };
  }
  if (existing.requestHash !== incoming.requestHash) {
    return { outcome: 'CONFLICT', reason: 'idempotency key reused with a different payload' };
  }
  if (existing.status === 'IN_FLIGHT') {
    return { outcome: 'CONFLICT', reason: 'idempotency key is still in flight' };
  }

  return { outcome: 'REPLAY', record: existing };
}
