import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import {
  IdempotencyRecord,
  IdempotencyRepository,
} from '../../common/contracts/repositories';
import { Id } from '../../common/contracts/views';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';

@Injectable()
export class TypeOrmIdempotencyRepository implements IdempotencyRepository {
  constructor(
    @InjectRepository(IdempotencyKeyEntity)
    private readonly repo: Repository<IdempotencyKeyEntity>,
  ) {}

  async insert(input: {
    actorId: Id;
    endpoint: string;
    key: string;
    requestHash: string;
    expiresAt: Date;
  }): Promise<Id> {
    const entity = this.repo.create({
      actorId: input.actorId,
      endpoint: input.endpoint,
      idemKey: input.key,
      requestHash: input.requestHash,
      status: 'IN_PROGRESS',
      responseCode: null,
      responseBody: null,
      expiresAt: input.expiresAt,
    });
    const saved = await this.repo.save(entity);
    return saved.id;
  }

  async find(actorId: Id, endpoint: string, key: string): Promise<IdempotencyRecord | null> {
    const row = await this.repo.findOne({
      where: { actorId, endpoint, idemKey: key },
    });
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      requestHash: row.requestHash,
      status: row.status as 'IN_PROGRESS' | 'COMPLETED',
      responseCode: row.responseCode,
      responseBody: row.responseBody,
      expiresAt: row.expiresAt,
    };
  }

  async complete(id: Id, responseCode: number, responseBody: string): Promise<void> {
    await this.repo.update(
      { id },
      {
        status: 'COMPLETED',
        responseCode,
        responseBody,
      },
    );
  }

  async delete(id: Id): Promise<void> {
    await this.repo.delete({ id });
  }

  async deleteExpired(before: Date): Promise<number> {
    const result = await this.repo.delete({
      expiresAt: LessThan(before),
    });
    return result.affected ?? 0;
  }
}
