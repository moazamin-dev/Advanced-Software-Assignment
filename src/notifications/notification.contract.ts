/**
 * Notification boundary for payment outcomes. Messages are rendered from safe
 * payment fields only; provider payloads and secrets never enter the record.
 */

export type NotificationChannel = 'SMS' | 'PUSH' | 'IN_TERMINAL';

export type NotificationStatus = 'PENDING' | 'DELIVERED' | 'UNDELIVERED';

export type NotificationRecipientType = 'CUSTOMER' | 'AGENT';

export type NotificationPaymentState = 'COMPLETED' | 'FAILED';

export interface NotificationRecord {
  readonly id: string;
  readonly paymentRef: string;
  readonly paymentState: NotificationPaymentState;
  readonly channel: NotificationChannel;
  readonly recipientType: NotificationRecipientType;
  readonly recipientId: string;
  readonly status: NotificationStatus;
  readonly attemptCount: number;
  readonly nextRetryAt?: Date;
  readonly lastError?: string;
  readonly subject: string;
  readonly message: string;
  readonly createdAt: Date;
}

export interface NotificationMessage {
  readonly notificationId: string;
  readonly channel: NotificationChannel;
  readonly recipientType: NotificationRecipientType;
  readonly recipientId: string;
  readonly paymentRef: string;
  readonly subject: string;
  readonly body: string;
}

export interface NotificationDispatchResult {
  readonly notifications: readonly NotificationRecord[];
  readonly delivered: readonly NotificationRecord[];
  readonly failed: readonly NotificationRecord[];
  readonly skipped: boolean;
}
