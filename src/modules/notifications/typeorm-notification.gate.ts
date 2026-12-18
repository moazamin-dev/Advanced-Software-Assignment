import { Inject, Injectable } from '@nestjs/common';
import { NotificationGate } from '../payments/orchestration/payment-orchestration';
import { NotificationsService } from './notifications.service';

/** Persists notification jobs; provider delivery is async and isolated. */
@Injectable()
export class TypeOrmNotificationGate implements NotificationGate {
  constructor(private readonly notifications: NotificationsService) {}

  async enqueue(input: {
    paymentRef: string;
    kind: 'COMPLETED' | 'FAILED';
    customerId: string;
    payerId: string;
    reason?: string;
  }): Promise<void> {
    await this.notifications.enqueuePaymentOutcome(input);
  }
}
