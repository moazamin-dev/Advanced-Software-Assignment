import { PaymentRecord, PaymentTransition } from './payment.contract';

/** Persistence port for payments and their append-only transition history. */
export interface PaymentRepository {
  findById(id: string): Promise<PaymentRecord | undefined>;
  findByPaymentRef(paymentRef: string): Promise<PaymentRecord | undefined>;
  save(payment: PaymentRecord): Promise<void>;
  appendTransition(transition: PaymentTransition): Promise<void>;
  listTransitions(paymentId: string): Promise<readonly PaymentTransition[]>;
}
