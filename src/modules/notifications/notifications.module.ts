import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationEntity } from './entities/notification.entity';
import { NotificationsService } from './notifications.service';
import { TypeOrmNotificationGate } from './typeorm-notification.gate';

@Module({
  imports: [TypeOrmModule.forFeature([NotificationEntity])],
  providers: [NotificationsService, TypeOrmNotificationGate],
  exports: [NotificationsService, TypeOrmNotificationGate],
})
export class NotificationsModule {}
