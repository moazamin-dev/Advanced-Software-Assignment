import {
  PaymentNotFoundError,
  PaymentRecord,
  PaymentState,
} from './payment.contract';
import { PaymentEventPublisher } from './payment.events';
import { PaymentRepository } from './payment.repository';
import {
  assertPaymentTransition,
  isTerminalPaymentState,
} from './payment-state-machine';

export interface PaymentTransitionCommand {
  readonly paymentId: string;
  readonly toState: PaymentState;
  readonly trigger: string;
  readonly actorId?: string;
  readonly reason?: string;
}

export interface PaymentTransitionServiceOptions {
  readonly repository: PaymentRepository;
  readonly events?: PaymentEventPublisher;
  readonly now?: () => Date;
}

/**
 * Applies one legal state transition, persists the new payment state and the
 * immutable transition row, then publishes the domain event.
 */
export class PaymentTransitionService {
  private readonly now: () => Date;

  constructor(private readonly options: PaymentTransitionServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async transition(command: PaymentTransitionCommand): Promise<PaymentRecord> {
    const payment = await this.options.repository.findById(command.paymentId);
    if (!payment) {
      throw new PaymentNotFoundError(command.paymentId);
    }

    assertPaymentTransition(payment.state, command.toState);

    const occurredAt = this.now();
    const updated: PaymentRecord = {
      ...payment,
      state: command.toState,
      failureReason:
        command.toState === 'FAILED'
          ? command.reason ?? payment.failureReason
          : payment.failureReason,
      finalizedAt: isTerminalPaymentState(command.toState)
        ? occurredAt
        : payment.finalizedAt,
    };
    const transition = {
      paymentId: payment.id,
      fromState: payment.state,
      toState: command.toState,
      trigger: command.trigger,
      actorId: command.actorId,
      occurredAt,
    };

    await this.options.repository.save(updated);
    await this.options.repository.appendTransition(transition);
    await this.options.events?.publish({
      type: 'PAYMENT_STATE_CHANGED',
      payment: updated,
      transition,
    });

    return updated;
  }
}
