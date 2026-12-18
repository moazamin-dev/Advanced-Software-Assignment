import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillerEntity } from '../billing/entities/biller.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationDiscrepancyEntity } from './entities/reconciliation-discrepancy.entity';
import { SettlementFileEntity } from './entities/settlement-file.entity';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      SettlementFileEntity,
      ReconciliationDiscrepancyEntity,
      PaymentEntity,
      PaymentTransitionEntity,
      BillerEntity,
    ]),
  ],
  controllers: [ReconciliationController],
  providers: [ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
