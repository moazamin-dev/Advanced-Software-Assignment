import { NotificationRecord } from './notification.contract';
import { NotificationRepository } from './notification.repository';
import {
  nextRetryAt as computeNextRetryAt,
} from './notification-retry.policy';
import { sanitizeNotificationText } from './payment-notification.template';
import { NotificationProvider } from './providers/notification.provider';

export interface NotificationRetryWorkerOptions {
  readonly repository: NotificationRepository;
  readonly providers: readonly NotificationProvider[];
  readonly now?: () => Date;
}

export interface NotificationRetryResult {
  readonly processed: readonly NotificationRecord[];
  readonly delivered: readonly NotificationRecord[];
  readonly rescheduled: readonly NotificationRecord[];
  readonly undelivered: readonly NotificationRecord[];
}

/**
 * Processes due PENDING notifications independently. Persisted attempt count
 * and nextRetryAt make the schedule restart-safe; delivered rows are never
 * selected again. Provider failures only update notification state.
 */
export class NotificationRetryWorker {
  private readonly now: () => Date;

  constructor(private readonly options: NotificationRetryWorkerOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async runDue(): Promise<NotificationRetryResult> {
    const now = this.now();
    const due = await this.options.repository.listDue(now);

    const processed: NotificationRecord[] = [];
    const delivered: NotificationRecord[] = [];
    const rescheduled: NotificationRecord[] = [];
    const undelivered: NotificationRecord[] = [];

    for (const notification of due) {
      if (notification.status !== 'PENDING') {
        continue;
      }

      const attemptCount = notification.attemptCount + 1;
      const provider = this.options.providers.find(
        (candidate) => candidate.channel === notification.channel,
      );

      if (!provider) {
        const terminal: NotificationRecord = {
          ...notification,
          status: 'UNDELIVERED',
          attemptCount,
          nextRetryAt: undefined,
          lastError: 'No notification provider registered',
        };
        await this.options.repository.save(terminal);
        processed.push(terminal);
        undelivered.push(terminal);
        continue;
      }

      try {
        await provider.send({
          notificationId: notification.id,
          channel: notification.channel,
          recipientType: notification.recipientType,
          recipientId: notification.recipientId,
          paymentRef: notification.paymentRef,
          subject: notification.subject,
          body: notification.message,
        });
        const sent: NotificationRecord = {
          ...notification,
          status: 'DELIVERED',
          attemptCount,
          nextRetryAt: undefined,
        };
        await this.options.repository.save(sent);
        processed.push(sent);
        delivered.push(sent);
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : String(error);
        const lastError = sanitizeNotificationText(detail);
        const retryAt = computeNextRetryAt(attemptCount, now);

        if (!retryAt) {
          const terminal: NotificationRecord = {
            ...notification,
            status: 'UNDELIVERED',
            attemptCount,
            nextRetryAt: undefined,
            lastError,
          };
          await this.options.repository.save(terminal);
          processed.push(terminal);
          undelivered.push(terminal);
          continue;
        }

        const retry: NotificationRecord = {
          ...notification,
          status: 'PENDING',
          attemptCount,
          nextRetryAt: retryAt,
          lastError,
        };
        await this.options.repository.save(retry);
        processed.push(retry);
        rescheduled.push(retry);
      }
    }

    return { processed, delivered, rescheduled, undelivered };
  }
}
