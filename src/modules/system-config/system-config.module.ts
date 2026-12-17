import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import { CLOCK_PORT, RUNTIME_CONFIG_PORT, SYSTEM_CONFIG_REPOSITORY } from '../../common/contracts/tokens';
import { AuditModule } from '../audit/audit.module';
import { AdminReportsController } from './admin-reports.controller';
import { SystemConfigurationEntity } from './entities/system-configuration.entity';
import { ReportsService } from './reports.service';
import { SystemConfigController } from './system-config.controller';
import { SystemConfigRepository } from './system-config.repository';
import { SystemConfigService } from './system-config.service';

@Module({
  imports: [TypeOrmModule.forFeature([SystemConfigurationEntity]), AuditModule],
  controllers: [SystemConfigController, AdminReportsController],
  providers: [
    SystemClock,
    { provide: CLOCK_PORT, useExisting: SystemClock },
    SystemConfigRepository,
    { provide: SYSTEM_CONFIG_REPOSITORY, useExisting: SystemConfigRepository },
    SystemConfigService,
    { provide: RUNTIME_CONFIG_PORT, useExisting: SystemConfigService },
    ReportsService,
  ],
  exports: [RUNTIME_CONFIG_PORT, SystemConfigService],
})
export class SystemConfigModule {}
