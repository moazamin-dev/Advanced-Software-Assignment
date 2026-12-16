import { Injectable } from '@nestjs/common';
import { NotificationGate } from '../orchestration/payment-orchestration';

/**
 * Notification delivery/providers and retry workers are deferred for #28.
 * The port is wired so payment state is already producer-independent.
 */
@Injectable()
export class NoopNotificationGate implements NotificationGate {
  async enqueue(_input: {
    paymentRef: string;
    kind: 'COMPLETED' | 'FAILED';
    customerId: string;
    payerId: string;
    reason?: string;
  }): Promise<void> {
    void _input;
  }
}
