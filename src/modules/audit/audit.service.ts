import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  AuditWriter,
  DeniedAccessAuditor,
  TransactionRunner,
} from '../../common/contracts/ports';
import type { AuditRepository } from '../../common/contracts/repositories';
import { AUDIT_REPOSITORY, TRANSACTION_RUNNER } from '../../common/contracts/tokens';
import type { AuditEvent, AuditEventView } from '../../common/contracts/views';
import { ValidationError } from '../../common/errors/errors';
import { buildPage, PageResponse } from '../../common/pagination/pagination';
import { AuditSearchQueryDto } from './dto/audit.dto';

@Injectable()
export class AuditService {
  constructor(
    @Inject(AUDIT_REPOSITORY)
    private readonly audit: AuditRepository,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx?: TransactionRunner,
  ) {}

  async write(event: AuditEvent, manager?: EntityManager): Promise<void> {
    if (manager) {
      await this.audit.insert(event, manager);
      return;
    }
    if (this.tx) {
      await this.tx.run((m) => this.audit.insert(event, m));
      return;
    }
    await this.audit.insert(event);
  }

  async search(query: AuditSearchQueryDto): Promise<PageResponse<AuditEventView>> {
    if (query.from && query.to && query.from.getTime() > query.to.getTime()) {
      throw new ValidationError('Invalid date range: from must be <= to', [
        { field: 'from', message: 'from must be less than or equal to to' },
      ]);
    }

    const offset = (query.page - 1) * query.limit;
    const rows = await this.audit.search(
      {
        reference: query.reference,
        actorId: query.actorId,
        actorType: query.actorType,
        action: query.action,
        targetTable: query.targetTable,
        targetId: query.targetId,
        triggerSource: query.triggerSource,
        from: query.from,
        to: query.to,
        order: query.order ?? 'asc',
      },
      query.limit + 1,
      offset,
    );

    return buildPage(rows, query.page, query.limit);
  }
}

@Injectable()
export class AuditWriterAdapter implements AuditWriter {
  constructor(private readonly audit: AuditService) {}

  async write(event: AuditEvent, manager?: EntityManager): Promise<void> {
    await this.audit.write(event, manager);
  }
}

@Injectable()
export class DeniedAccessAuditorAdapter implements DeniedAccessAuditor {
  constructor(
    private readonly audit: AuditService,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
  ) {}

  async record(event: AuditEvent): Promise<void> {
    await this.tx.run((manager) => this.audit.write(event, manager));
  }
}
