import {
  PaymentRecord,
  PaymentTransition,
} from '../payment.contract';
import { PaymentRepository } from '../payment.repository';

/** In-memory persistence double for payment-domain TDD. */
export class InMemoryPaymentRepository implements PaymentRepository {
  private readonly payments = new Map<string, PaymentRecord>();
  private readonly transitions: PaymentTransition[] = [];

  constructor(initialPayments: readonly PaymentRecord[] = []) {
    for (const payment of initialPayments) {
      this.payments.set(payment.id, payment);
    }
  }

  async findById(id: string): Promise<PaymentRecord | undefined> {
    return this.payments.get(id);
  }

  async findByPaymentRef(
    paymentRef: string,
  ): Promise<PaymentRecord | undefined> {
    return [...this.payments.values()].find(
      (payment) => payment.paymentRef === paymentRef,
    );
  }

  async save(payment: PaymentRecord): Promise<void> {
    this.payments.set(payment.id, payment);
  }

  async appendTransition(transition: PaymentTransition): Promise<void> {
    this.transitions.push(transition);
  }

  async listTransitions(
    paymentId: string,
  ): Promise<readonly PaymentTransition[]> {
    return this.transitions.filter(
      (transition) => transition.paymentId === paymentId,
    );
  }
}
