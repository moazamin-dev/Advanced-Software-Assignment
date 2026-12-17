import { PaymentRecord, PaymentTransition } from './payment.contract';

export interface PaymentStateChangedEvent {
  readonly type: 'PAYMENT_STATE_CHANGED';
  readonly payment: PaymentRecord;
  readonly transition: PaymentTransition;
}

export type PaymentEvent = PaymentStateChangedEvent;

/** Consumers (notifications, audit, reconciliation) subscribe through this port. */
export interface PaymentEventPublisher {
  publish(event: PaymentEvent): void | Promise<void>;
}
