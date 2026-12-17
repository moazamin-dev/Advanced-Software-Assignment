import {
  NotificationChannel,
  NotificationRecipientType,
  NotificationStatus,
} from './notification.contract';
import { NotificationRepository } from './notification.repository';
import { sanitizeNotificationText } from './payment-notification.template';

export interface NotificationHistoryEntry {
  readonly channel: NotificationChannel;
  readonly recipientType: NotificationRecipientType;
  readonly recipientId: string;
  readonly status: NotificationStatus;
  readonly attemptCount: number;
  readonly lastError?: string;
}

export interface PaymentNotificationHistory {
  readonly paymentRef: string;
  readonly entries: readonly NotificationHistoryEntry[];
  readonly hasUndelivered: boolean;
}

/** Read model exposed to payment history / support views. */
export class NotificationHistoryService {
  constructor(private readonly repository: NotificationRepository) {}

  async forPayment(
    paymentRef: string,
  ): Promise<PaymentNotificationHistory> {
    const notifications = await this.repository.listByPayment(paymentRef);
    const entries: NotificationHistoryEntry[] = notifications.map(
      (notification) => ({
        channel: notification.channel,
        recipientType: notification.recipientType,
        recipientId: notification.recipientId,
        status: notification.status,
        attemptCount: notification.attemptCount,
        lastError: notification.lastError
          ? sanitizeNotificationText(notification.lastError)
          : undefined,
      }),
    );

    return {
      paymentRef,
      entries,
      hasUndelivered: entries.some(
        (entry) => entry.status === 'UNDELIVERED',
      ),
    };
  }
}
