import { Inject, Injectable, Optional } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type {
  ClockPort,
  IdempotencyPort,
  IdempotencyReservation,
} from '../../common/contracts/ports';
import type { IdempotencyRepository } from '../../common/contracts/repositories';
import { CLOCK_PORT, IDEMPOTENCY_REPOSITORY } from '../../common/contracts/tokens';
import type { Id } from '../../common/contracts/views';
import { IDEMPOTENCY_DEFAULT_TTL_HOURS } from './idempotency.constants';

@Injectable()
export class IdempotencyService implements IdempotencyPort {
  constructor(
    @Inject(IDEMPOTENCY_REPOSITORY)
    private readonly repo: IdempotencyRepository,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
    @Optional()
    private readonly ttlHours = IDEMPOTENCY_DEFAULT_TTL_HOURS,
  ) {}

  async reserve(input: {
    actorId: Id;
    endpoint: string;
    key: string;
    requestHash: string;
  }): Promise<IdempotencyReservation> {
    const now = this.clock.now();
    const existing = await this.repo.find(input.actorId, input.endpoint, input.key);

    if (existing) {
      if (existing.expiresAt.getTime() <= now.getTime()) {
        await this.repo.delete(existing.id);
      } else {
        return this.resolveExisting(existing, input.requestHash);
      }
    }

    const expiresAt = new Date(now.getTime() + this.ttlHours * 3600 * 1000);
    try {
      const id = await this.repo.insert({
        actorId: input.actorId,
        endpoint: input.endpoint,
        key: input.key,
        requestHash: input.requestHash,
        expiresAt,
      });
      return { state: 'NEW', id };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await this.repo.find(input.actorId, input.endpoint, input.key);
        if (raced) {
          return this.resolveExisting(raced, input.requestHash);
        }
        return { state: 'IN_FLIGHT' };
      }
      throw error;
    }
  }

  async complete(id: Id, responseCode: number, responseBody: string): Promise<void> {
    await this.repo.complete(id, responseCode, responseBody);
  }

  async release(id: Id): Promise<void> {
    await this.repo.delete(id);
  }

  async purgeExpired(): Promise<number> {
    return this.repo.deleteExpired(this.clock.now());
  }

  private resolveExisting(
    existing: {
      requestHash: string;
      status: 'IN_PROGRESS' | 'COMPLETED';
      responseCode: number | null;
      responseBody: string | null;
    },
    requestHash: string,
  ): IdempotencyReservation {
    if (existing.requestHash !== requestHash) {
      return { state: 'MISMATCH' };
    }
    if (existing.status === 'IN_PROGRESS') {
      return { state: 'IN_FLIGHT' };
    }
    return {
      state: 'REPLAY',
      responseCode: existing.responseCode ?? 200,
      responseBody: existing.responseBody ?? '{}',
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (error instanceof QueryFailedError) {
    const driverError = error.driverError as { code?: string } | undefined;
    return driverError?.code === '23505';
  }
  const maybeCode = (error as { code?: string } | undefined)?.code;
  return maybeCode === '23505';
}
