import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import { CATALOG_QUERY_PORT, CATALOG_REPOSITORY, CLOCK_PORT } from '../../common/contracts/tokens';
import { AuditModule } from '../audit/audit.module';
import { AdminCatalogController } from './admin-catalog.controller';
import { CatalogController } from './catalog.controller';
import { CatalogRepository } from './catalog.repository';
import { CatalogService } from './catalog.service';
import { BillerInputFieldEntity } from './entities/biller-input-field.entity';
import { BillerServiceEntity } from './entities/biller-service.entity';
import { BillerEntity } from './entities/biller.entity';
import { PromotionEntity } from './entities/promotion.entity';

@Module({
  imports: [TypeOrmModule.forFeature([BillerEntity, BillerServiceEntity, BillerInputFieldEntity, PromotionEntity]), AuditModule],
  controllers: [CatalogController, AdminCatalogController],
  providers: [
    SystemClock,
    { provide: CLOCK_PORT, useExisting: SystemClock },
    CatalogRepository,
    { provide: CATALOG_REPOSITORY, useExisting: CatalogRepository },
    CatalogService,
    { provide: CATALOG_QUERY_PORT, useExisting: CatalogService },
  ],
  exports: [CATALOG_QUERY_PORT, CatalogService],
})
export class CatalogModule {}
