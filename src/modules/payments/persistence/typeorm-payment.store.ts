import { Injectable } from '@nestjs/common';
import { Money } from '../../../common/money/money';
import { BillerEntity } from '../../billing/entities/biller.entity';
import { PaymentEntity } from '../entities/payment.entity';
import { PaymentTransitionEntity } from '../entities/payment-transition.entity';
import {
  BillerPaymentOutcome,
  PaymentRecord,
  PaymentStore,
} from '../orchestration/payment-orchestration';
import {
  PaymentState,
  PaymentTransitionRecord,
  isFinalPaymentState,
} from '../state/payment-state';
import { PaymentUnitOfWork } from './payment-unit-of-work';

@Injectable()
export class TypeOrmPaymentStore implements PaymentStore {
  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async create(payment: PaymentRecord): Promise<PaymentRecord> {
    const biller = await this.unitOfWork.manager.getRepository(BillerEntity).findOne({
      where: { code: payment.billerCode },
    });
    if (!biller) throw new Error(`Biller unavailable: ${payment.billerCode}`);

    const repo = this.unitOfWork.manager.getRepository(PaymentEntity);
    const entity = repo.create({
      paymentRef: payment.paymentRef,
      quoteId: payment.quoteId,
      customerId: payment.customerId,
      payerWalletId: payment.payerWalletId ?? payment.payerId,
      agentId: payment.payerRole === 'AGENT' ? payment.payerId : null,
      billerId: String(biller.id),
      subscriberIdentifier: payment.subscriberIdentifier,
      principalAmount: payment.amounts.principal.roundToCents().toString(),
      serviceFee: payment.amounts.fee.roundToCents().toString(),
      totalAmount: payment.amounts.total.roundToCents().toString(),
      commissionAmount: payment.amounts.commission.roundToCents().toString(),
      currency: 'EGP',
      state: PaymentState.INITIATED,
      billerReference: null,
      failureReason: null,
      cairoBusinessDate: payment.cairoBusinessDate,
      createdAt: payment.createdAt,
      finalizedAt: null,
    });
    const saved = await repo.save(entity);

    const first = payment.lifecycle.transitions[0];
    await this.unitOfWork.manager.getRepository(PaymentTransitionEntity).insert({
      paymentId: String(saved.id),
      fromState: first?.fromState ?? null,
      toState: first?.toState ?? PaymentState.INITIATED,
      triggerSource: first?.trigger ?? 'PAYMENT_INITIATED',
      actorId: first?.actorId ?? 'SYSTEM',
      occurredAt: first?.occurredAt ?? payment.createdAt,
    });

    return this.toRecord(saved, [this.toTransitionRecord(first, payment.createdAt)]);
  }

  async save(payment: PaymentRecord): Promise<void> {
    const existing = await this.lockedPayment(payment.paymentRef);
    if (!existing) throw new Error(`Payment not found: ${payment.paymentRef}`);

    const persisted = await this.transitionsFor(String(existing.id));
    const newTransitions = payment.lifecycle.transitions.slice(persisted.length);
    if (newTransitions.length > 0) {
      await this.unitOfWork.manager.getRepository(PaymentTransitionEntity).insert(
        newTransitions.map((transition) => ({
          paymentId: String(existing.id),
          fromState: transition.fromState,
          toState: transition.toState,
          triggerSource: transition.trigger,
          actorId: transition.actorId,
          occurredAt: transition.occurredAt,
        })),
      );
    }

    const final = isFinalPaymentState(payment.lifecycle.state);
    await this.unitOfWork.manager.getRepository(PaymentEntity).update(
      { id: existing.id },
      {
        state: payment.lifecycle.state,
        commissionAmount: payment.amounts.commission.roundToCents().toString(),
        ...(final ? { finalizedAt: payment.lifecycle.transitions.at(-1)?.occurredAt ?? new Date() } : {}),
      },
    );
  }

  async findSameBillInProgress(
    billerCode: string,
    subscriberIdentifier: string,
    customerId: string,
  ): Promise<PaymentRecord[]> {
    const rows = await this.unitOfWork.manager
      .createQueryBuilder(PaymentEntity, 'payment')
      .innerJoin(BillerEntity, 'biller', 'biller.id = payment.billerId')
      .where('biller.code = :billerCode', { billerCode })
      .andWhere('payment.subscriberIdentifier = :subscriberIdentifier', { subscriberIdentifier })
      .andWhere('payment.customerId = :customerId', { customerId })
      .andWhere('payment.state IN (:...states)', {
        states: [PaymentState.SENT_TO_BILLER, PaymentState.UNKNOWN],
      })
      .getMany();

    return Promise.all(
      rows.map(async (row) => {
        const record = await this.toRecord(row);
        const biller = await this.unitOfWork.manager.getRepository(BillerEntity).findOne({
          where: { id: row.billerId },
        });
        return { ...record, billerCode: biller?.code ?? '' };
      }),
    );
  }

  async recordBillerResponse(input: {
    paymentRef: string;
    outcome: BillerPaymentOutcome;
    billerReference?: string;
    rawResponse?: string;
    occurredAt: Date;
  }): Promise<void> {
    const failureReason =
      input.outcome === 'SUCCESS'
        ? null
        : input.rawResponse ?? `${input.outcome.toLowerCase()} from biller`;
    await this.unitOfWork.manager.getRepository(PaymentEntity).update(
      { paymentRef: input.paymentRef },
      {
        ...(input.billerReference ? { billerReference: input.billerReference } : {}),
        ...(failureReason ? { failureReason } : {}),
      },
    );
  }

  private async lockedPayment(paymentRef: string): Promise<PaymentEntity | null> {
    return this.unitOfWork.manager
      .createQueryBuilder(PaymentEntity, 'payment')
      .where('payment.paymentRef = :paymentRef', { paymentRef })
      .setLock('pessimistic_write')
      .getOne();
  }

  private async transitionsFor(paymentId: string): Promise<PaymentTransitionRecord[]> {
    const rows = await this.unitOfWork.manager.getRepository(PaymentTransitionEntity).find({
      where: { paymentId },
      order: { occurredAt: 'ASC', id: 'ASC' },
    });
    return rows.map((row) => this.toTransitionRecord(row, row.occurredAt));
  }

  private toTransitionRecord(
    transition: Partial<PaymentTransitionEntity> | undefined,
    fallbackAt: Date,
  ): PaymentTransitionRecord {
    return {
      fromState: transition?.fromState ?? null,
      toState: transition?.toState ?? PaymentState.INITIATED,
      trigger: transition?.triggerSource ?? 'PAYMENT_INITIATED',
      actorId: transition?.actorId ?? 'SYSTEM',
      occurredAt: transition?.occurredAt ?? fallbackAt,
    };
  }

  private async toRecord(entity: PaymentEntity): Promise<PaymentRecord>;
  private async toRecord(entity: PaymentEntity, transitions: readonly PaymentTransitionRecord[]): Promise<PaymentRecord>;
  private async toRecord(
    entity: PaymentEntity,
    transitions?: readonly PaymentTransitionRecord[],
  ): Promise<PaymentRecord> {
    const history = transitions
      ? [...transitions]
      : await this.transitionsFor(String(entity.id));
    const state = history.at(-1)?.toState ?? entity.state;
    return {
      paymentRef: entity.paymentRef,
      quoteId: entity.quoteId ? String(entity.quoteId) : '',
      customerId: String(entity.customerId),
      payerId: entity.agentId ? String(entity.agentId) : String(entity.customerId),
      payerWalletId: String(entity.payerWalletId),
      payerRole: entity.agentId ? 'AGENT' : 'CUSTOMER',
      billerCode: '',
      subscriberIdentifier: entity.subscriberIdentifier,
      amounts: {
        principal: Money.parse(String(entity.principalAmount)),
        fee: Money.parse(String(entity.serviceFee)),
        total: Money.parse(String(entity.totalAmount)),
        commission: Money.parse(String(entity.commissionAmount)),
      },
      cairoBusinessDate: String(entity.cairoBusinessDate),
      createdAt: entity.createdAt,
      lifecycle: { state, transitions: history },
    };
  }
}
