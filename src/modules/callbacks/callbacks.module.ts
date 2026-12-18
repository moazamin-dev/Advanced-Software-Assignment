import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillerCallbackEntity } from '../payments/entities/biller-callback.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { BillerCallbacksController } from './biller-callbacks.controller';

@Module({
  imports: [NotificationsModule, TypeOrmModule.forFeature([BillerCallbackEntity])],
  controllers: [BillerCallbacksController],
})
export class CallbacksModule {}
