import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { BillerEntity } from './entities/biller.entity';
import { BillerInputFieldEntity } from './entities/biller-input-field.entity';
import { PromotionEntity } from './entities/promotion.entity';
import { BillQuoteEntity } from './entities/bill-quote.entity';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';

@Module({
  imports: [TypeOrmModule.forFeature([BillerEntity, BillerInputFieldEntity, PromotionEntity, BillQuoteEntity])],
  controllers: [BillingController],
  providers: [BillingService, BillerAdapterFactory],
  exports: [BillingService],
})
export class BillingModule {}
