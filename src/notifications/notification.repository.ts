import { NotificationRecord } from './notification.contract';

/** Persistence port for notification state and retry scheduling. */
export interface NotificationRepository {
  save(notification: NotificationRecord): Promise<void>;
  findById(id: string): Promise<NotificationRecord | undefined>;
  listByPayment(
    paymentRef: string,
  ): Promise<readonly NotificationRecord[]>;
  /** Pending notifications whose persisted nextRetryAt is due. */
  listDue(at: Date): Promise<readonly NotificationRecord[]>;
}
