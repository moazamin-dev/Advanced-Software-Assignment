import {
  NotificationChannel,
  NotificationMessage,
} from '../notification.contract';
import { NotificationProvider } from '../providers/notification.provider';

/** Scriptable provider that records attempts, sent messages, and failures. */
export class FakeNotificationProvider implements NotificationProvider {
  readonly attempts: NotificationMessage[] = [];
  readonly sent: NotificationMessage[] = [];
  private failure?: Error;

  constructor(readonly channel: NotificationChannel) {}

  failWith(error: Error): this {
    this.failure = error;
    return this;
  }

  async send(message: NotificationMessage): Promise<void> {
    this.attempts.push(message);
    if (this.failure) {
      throw this.failure;
    }
    this.sent.push(message);
  }
}

export function createFakeNotificationProviders(): Record<
  NotificationChannel,
  FakeNotificationProvider
> {
  return {
    SMS: new FakeNotificationProvider('SMS'),
    PUSH: new FakeNotificationProvider('PUSH'),
    IN_TERMINAL: new FakeNotificationProvider('IN_TERMINAL'),
  };
}
