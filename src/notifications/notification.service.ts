import { PaymentRecord } from '../payments/payment.contract';
import {
  NotificationChannel,
  NotificationDispatchResult,
  NotificationRecord,
  NotificationRecipientType,
} from './notification.contract';
import { NotificationRepository } from './notification.repository';
import {
  renderPaymentNotification,
  sanitizeNotificationText,
} from './payment-notification.template';
import { nextRetryAt } from './notification-retry.policy';
import { NotificationProvider } from './providers/notification.provider';

export interface NotificationServiceOptions {
  readonly repository: NotificationRepository;
  readonly providers: readonly NotificationProvider[];
  readonly now?: () => Date;
  readonly idFactory?: () => string;
}

interface NotificationTarget {
  readonly channel: NotificationChannel;
  readonly recipientType: NotificationRecipientType;
  readonly recipientId: string;
}

/**
 * Fans a payment outcome out to independent channel notifications. A provider
 * failure is captured on that notification only; payment state is never read
 * back or mutated here.
 */
export class NotificationService {
  private readonly now: () => Date;
  private readonly idFactory: () => string;
  private sequence = 0;

  constructor(private readonly options: NotificationServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.idFactory =
      options.idFactory ?? (() => `notification-${++this.sequence}`);
  }

  async notifyPaymentOutcome(
    payment: PaymentRecord,
  ): Promise<NotificationDispatchResult> {
    if (payment.state !== 'COMPLETED' && payment.state !== 'FAILED') {
      return {
        notifications: [],
        delivered: [],
        failed: [],
        skipped: true,
      };
    }

    const notifications: NotificationRecord[] = [];
    const delivered: NotificationRecord[] = [];
    const failed: NotificationRecord[] = [];

    for (const target of targetsFor(payment)) {
      const rendered = renderPaymentNotification({
        payment,
        recipientType: target.recipientType,
        channel: target.channel,
      });
      const base: NotificationRecord = {
        id: this.idFactory(),
        paymentRef: payment.paymentRef,
        paymentState: payment.state,
        channel: target.channel,
        recipientType: target.recipientType,
        recipientId: target.recipientId,
        status: 'PENDING',
        attemptCount: 0,
        subject: rendered.subject,
        message: rendered.body,
        createdAt: this.now(),
      };
      await this.options.repository.save(base);

      const provider = this.options.providers.find(
        (candidate) => candidate.channel === target.channel,
      );
      if (!provider) {
        const undelivered: NotificationRecord = {
          ...base,
          status: 'UNDELIVERED',
          lastError: 'No notification provider registered',
        };
        await this.options.repository.save(undelivered);
        notifications.push(undelivered);
        failed.push(undelivered);
        continue;
      }

      try {
        await provider.send({
          notificationId: base.id,
          channel: base.channel,
          recipientType: base.recipientType,
          recipientId: base.recipientId,
          paymentRef: base.paymentRef,
          subject: base.subject,
          body: base.message,
        });
        const sent: NotificationRecord = {
          ...base,
          status: 'DELIVERED',
          attemptCount: 1,
        };
        await this.options.repository.save(sent);
        notifications.push(sent);
        delivered.push(sent);
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : String(error);
        const pending: NotificationRecord = {
          ...base,
          status: 'PENDING',
          attemptCount: 1,
          nextRetryAt: nextRetryAt(1, base.createdAt),
          lastError: sanitizeNotificationText(detail),
        };
        await this.options.repository.save(pending);
        notifications.push(pending);
        failed.push(pending);
      }
    }

    return { notifications, delivered, failed, skipped: false };
  }
}

function targetsFor(payment: PaymentRecord): NotificationTarget[] {
  const targets: NotificationTarget[] = [
    {
      channel: 'SMS',
      recipientType: 'CUSTOMER',
      recipientId: payment.customerId,
    },
    {
      channel: 'PUSH',
      recipientType: 'CUSTOMER',
      recipientId: payment.customerId,
    },
  ];

  if (payment.agentId) {
    targets.push(
      {
        channel: 'SMS',
        recipientType: 'AGENT',
        recipientId: payment.agentId,
      },
      {
        channel: 'IN_TERMINAL',
        recipientType: 'AGENT',
        recipientId: payment.agentId,
      },
    );
  }

  return targets;
}
