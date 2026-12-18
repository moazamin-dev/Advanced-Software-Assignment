import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationEntity } from './entities/notification.entity';
import { NOTIFICATION_PROVIDER } from './notification-provider';
import { ConsoleNotificationProvider } from './providers/console-notification.provider';
import { HttpSmsNotificationProvider } from './providers/http-sms-notification.provider';
import { NotificationsService } from './notifications.service';
import { TypeOrmNotificationGate } from './typeorm-notification.gate';

@Module({
  imports: [TypeOrmModule.forFeature([NotificationEntity])],
  providers: [
    NotificationsService,
    TypeOrmNotificationGate,
    {
      provide: NOTIFICATION_PROVIDER,
      useFactory: () => {
        const url = process.env.SMS_GATEWAY_URL;
        return url
          ? new HttpSmsNotificationProvider(url)
          : new ConsoleNotificationProvider();
      },
    },
  ],
  exports: [NotificationsService, TypeOrmNotificationGate, NOTIFICATION_PROVIDER],
})
export class NotificationsModule {}
