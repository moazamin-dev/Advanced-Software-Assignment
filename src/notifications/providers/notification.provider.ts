import {
  NotificationChannel,
  NotificationMessage,
} from '../notification.contract';

/** One provider per channel (SMS gateway, push service, terminal socket). */
export interface NotificationProvider {
  readonly channel: NotificationChannel;
  send(message: NotificationMessage): Promise<void>;
}
