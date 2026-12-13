import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AUDIT_REPOSITORY,
  AUDIT_WRITER,
  DENIED_ACCESS_AUDITOR,
} from '../../common/contracts/tokens';
import { AuditController } from './audit.controller';
import {
  AuditService,
  AuditWriterAdapter,
  DeniedAccessAuditorAdapter,
} from './audit.service';
import { AuditLogEntity } from './entities/audit-log.entity';
import { TypeOrmAuditRepository } from './typeorm-audit.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLogEntity])],
  controllers: [AuditController],
  providers: [
    TypeOrmAuditRepository,
    {
      provide: AUDIT_REPOSITORY,
      useExisting: TypeOrmAuditRepository,
    },
    AuditService,
    AuditWriterAdapter,
    DeniedAccessAuditorAdapter,
    {
      provide: AUDIT_WRITER,
      useExisting: AuditWriterAdapter,
    },
    {
      provide: DENIED_ACCESS_AUDITOR,
      useExisting: DeniedAccessAuditorAdapter,
    },
  ],
  exports: [AuditService, AUDIT_WRITER, DENIED_ACCESS_AUDITOR],
})
export class AuditModule {}
