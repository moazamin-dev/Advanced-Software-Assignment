import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BillerIntegrationModule } from './biller-integration';
import { TopUpNetCallbackModule } from './callbacks/topupnet-callback.module';
import { NotificationModule } from './notifications/notification.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';

@Module({
  imports: [
    BillerIntegrationModule.forRoot(),
    TopUpNetCallbackModule,
    NotificationModule,
    ReconciliationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
