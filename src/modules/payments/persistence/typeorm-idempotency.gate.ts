import { Injectable } from '@nestjs/common';
import {
  IdempotencyKeyRecord,
  IdempotencyScope,
  IdempotencyStatus,
  isIdempotencyExpired,
} from '../idempotency/idempotency';
import { IdempotencyKeyEntity } from '../entities/idempotency-key.entity';
import { PaymentConflictError } from '../orchestration/payment-orchestration';
import { PaymentUnitOfWork } from './payment-unit-of-work';

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505';
}

@Injectable()
export class TypeOrmIdempotencyGate {
  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async find(scope: IdempotencyScope): Promise<IdempotencyKeyRecord | null> {
    const entity = await this.unitOfWork.manager.getRepository(IdempotencyKeyEntity).findOne({
      where: {
        actorId: scope.actorId,
        endpoint: scope.endpoint,
        idemKey: scope.key,
      },
    });
    return entity ? this.toRecord(entity) : null;
  }

  async reserve(record: IdempotencyKeyRecord): Promise<void> {
    const existing = await this.find(record);
    if (existing && !isIdempotencyExpired(existing, record.createdAt)) {
      throw new PaymentConflictError('idempotency key is already in flight or completed');
    }

    const values = {
      actorId: record.actorId,
      endpoint: record.endpoint,
      idemKey: record.key,
      requestHash: record.requestHash,
      status: record.status,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      responseCode: null,
      responseBody: null,
    };
    const repo = this.unitOfWork.manager.getRepository(IdempotencyKeyEntity);
    try {
      if (existing) {
        await repo.update(
          { actorId: record.actorId, endpoint: record.endpoint, idemKey: record.key },
          values,
        );
      } else {
        await repo.insert(values);
      }
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new PaymentConflictError('idempotency key is already in flight or completed');
      }
      throw err;
    }
  }

  async complete(
    record: IdempotencyScope,
    status: IdempotencyStatus,
    responseCode: number,
    responseBody: string,
  ): Promise<void> {
    await this.unitOfWork.manager.getRepository(IdempotencyKeyEntity).update(
      { actorId: record.actorId, endpoint: record.endpoint, idemKey: record.key },
      { status, responseCode, responseBody },
    );
  }

  private toRecord(entity: IdempotencyKeyEntity): IdempotencyKeyRecord {
    return {
      actorId: String(entity.actorId),
      endpoint: entity.endpoint,
      key: entity.idemKey,
      requestHash: entity.requestHash,
      status: entity.status as IdempotencyStatus,
      createdAt: entity.createdAt,
      expiresAt: entity.expiresAt,
      ...(entity.responseCode === null || entity.responseCode === undefined ? {} : { responseCode: entity.responseCode }),
      ...(entity.responseBody === null || entity.responseBody === undefined ? {} : { responseBody: entity.responseBody }),
    };
  }
}
