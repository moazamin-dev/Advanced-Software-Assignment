import { NotificationRecord } from '../notification.contract';
import { NotificationRepository } from '../notification.repository';

/** In-memory notification store for fan-out and retry TDD. */
export class InMemoryNotificationRepository
  implements NotificationRepository
{
  private readonly notifications = new Map<string, NotificationRecord>();

  async save(notification: NotificationRecord): Promise<void> {
    this.notifications.set(notification.id, notification);
  }

  async findById(id: string): Promise<NotificationRecord | undefined> {
    return this.notifications.get(id);
  }

  async listByPayment(
    paymentRef: string,
  ): Promise<readonly NotificationRecord[]> {
    return [...this.notifications.values()].filter(
      (notification) => notification.paymentRef === paymentRef,
    );
  }

  async listDue(at: Date): Promise<readonly NotificationRecord[]> {
    return [...this.notifications.values()]
      .filter(
        (notification) =>
          notification.status === 'PENDING' &&
          notification.nextRetryAt !== undefined &&
          notification.nextRetryAt.getTime() <= at.getTime(),
      )
      .sort(
        (left, right) =>
          (left.nextRetryAt?.getTime() ?? 0) -
          (right.nextRetryAt?.getTime() ?? 0),
      );
  }

  all(): readonly NotificationRecord[] {
    return [...this.notifications.values()];
  }
}
