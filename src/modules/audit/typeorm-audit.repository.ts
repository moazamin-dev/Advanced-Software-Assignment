import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditRepository, AuditSearchFilter } from '../../common/contracts/repositories';
import { AuditEvent, AuditEventView } from '../../common/contracts/views';
import { AuditLogEntity } from './entities/audit-log.entity';

@Injectable()
export class TypeOrmAuditRepository implements AuditRepository {
  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly repo: Repository<AuditLogEntity>,
  ) {}

  async insert(event: AuditEvent, manager?: EntityManager): Promise<void> {
    const repository = manager ? manager.getRepository(AuditLogEntity) : this.repo;
    await repository
      .createQueryBuilder()
      .insert()
      .into(AuditLogEntity)
      .values({
        actorId: event.actor.id,
        actorType: event.actor.type,
        action: event.action,
        targetTable: event.targetTable,
        targetId: event.targetId,
        referenceCode: event.reference ?? null,
        triggerSource: event.triggerSource ?? null,
        reason: event.reason ?? null,
        beforeJson: event.before !== undefined ? JSON.stringify(event.before) : null,
        afterJson: event.after !== undefined ? JSON.stringify(event.after) : null,
      })
      .execute();
  }

  async search(
    filter: AuditSearchFilter,
    limit: number,
    offset: number,
  ): Promise<AuditEventView[]> {
    const qb = this.repo.createQueryBuilder('a');

    if (filter.reference !== undefined) {
      qb.andWhere('a.reference_code = :reference', { reference: filter.reference });
    }
    if (filter.actorId !== undefined) {
      qb.andWhere('a.actor_id = :actorId', { actorId: filter.actorId });
    }
    if (filter.actorType !== undefined) {
      qb.andWhere('a.actor_type = :actorType', { actorType: filter.actorType });
    }
    if (filter.action !== undefined) {
      qb.andWhere('a.action = :action', { action: filter.action });
    }
    if (filter.targetTable !== undefined) {
      qb.andWhere('a.target_table = :targetTable', { targetTable: filter.targetTable });
    }
    if (filter.targetId !== undefined) {
      qb.andWhere('a.target_id = :targetId', { targetId: filter.targetId });
    }
    if (filter.triggerSource !== undefined) {
      qb.andWhere('a.trigger_source = :triggerSource', {
        triggerSource: filter.triggerSource,
      });
    }
    if (filter.from !== undefined) {
      qb.andWhere('a.created_at >= :from', { from: filter.from });
    }
    if (filter.to !== undefined) {
      qb.andWhere('a.created_at <= :to', { to: filter.to });
    }

    const dir = filter.order === 'desc' ? 'DESC' : 'ASC';
    qb.orderBy('a.created_at', dir).addOrderBy('a.id', dir).take(limit).skip(offset);

    const rows = await qb.getMany();
    return rows.map((row) => this.toView(row));
  }

  private toView(entity: AuditLogEntity): AuditEventView {
    return {
      id: entity.id,
      actorId: entity.actorId,
      actorType: entity.actorType,
      action: entity.action,
      targetTable: entity.targetTable,
      targetId: entity.targetId,
      reference: entity.referenceCode,
      triggerSource: entity.triggerSource,
      reason: entity.reason,
      before: safeJsonParse(entity.beforeJson),
      after: safeJsonParse(entity.afterJson),
      createdAt: entity.createdAt,
    };
  }
}

function safeJsonParse(raw: string | null): unknown {
  if (raw === null) {
    return null;
  }
  return JSON.parse(raw) as unknown;
}
