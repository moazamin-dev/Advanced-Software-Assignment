import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Repository } from 'typeorm';
import { Money } from '../../common/money/money';
import { ActorType, AuditAction, LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { BillerFacade } from '../../biller-integration/facade/biller.facade';
import { BillerResult } from '../../biller-integration/contracts';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { RequeryScheduleEntity } from '../payments/entities/requery-schedule.entity';
import { PaymentState } from '../payments/state/payment-state';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { BillerEntity } from '../billing/entities/biller.entity';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class RequeryWorkerService {
  private readonly logger = new Logger(RequeryWorkerService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly billerFacade: BillerFacade,
    private readonly notifications: NotificationsService,
    @InjectRepository(RequeryScheduleEntity) private readonly schedules: Repository<RequeryScheduleEntity>,
    @InjectRepository(PaymentEntity) private readonly payments: Repository<PaymentEntity>,
    @InjectRepository(BillerEntity) private readonly billers: Repository<BillerEntity>,
  ) {}

  async processDue(limit = 50): Promise<number> {
    const due = await this.schedules.find({
      where: { status: 'PENDING', scheduledAt: LessThanOrEqual(new Date()) },
      order: { scheduledAt: 'ASC', id: 'ASC' },
      take: limit,
    });
    let handled = 0;
    for (const row of due) {
      await this.processOne(row);
      handled += 1;
    }
    return handled;
  }

  private async processOne(row: RequeryScheduleEntity): Promise<void> {
    const payment = await this.payments.findOne({ where: { id: row.paymentId } });
    if (!payment) {
      row.status = 'CANCELLED';
      row.executedAt = new Date();
      row.lastError = 'payment not found';
      await this.schedules.save(row);
      return;
    }
    if (payment.state !== PaymentState.UNKNOWN) {
      row.status = 'CANCELLED';
      row.executedAt = new Date();
      row.lastError = `payment resolved: ${payment.state}`;
      await this.schedules.save(row);
      return;
    }

    const biller = await this.billers.findOne({ where: { id: payment.billerId } });
    if (!biller) {
      row.status = 'CANCELLED';
      row.executedAt = new Date();
      row.lastError = 'biller not found';
      await this.schedules.save(row);
      return;
    }

    const reference = payment.billerReference ?? payment.paymentRef;
    let result: BillerResult;
    try {
      result = await this.billerFacade.queryStatus(biller.code, reference);
    } catch (err) {
      row.status = 'EXECUTED';
      row.executedAt = new Date();
      row.lastError = err instanceof Error ? err.message : String(err);
      row.resultOutcome = 'ERROR';
      await this.schedules.save(row);
      this.logger.warn(`Requery ${row.id} failed: ${row.lastError}`);
      return;
    }

    row.status = 'EXECUTED';
    row.executedAt = new Date();
    row.resultOutcome = result.outcome;
    row.lastError = result.message ?? null;
    await this.schedules.save(row);

    if (result.outcome === 'COMPLETED') {
      await this.resolveCompleted(payment.paymentRef, result.billerReference);
      await this.cancelPending(String(payment.id));
      return;
    }
    if (result.outcome === 'FAILED') {
      await this.resolveFailed(payment.paymentRef, result.message ?? 'biller refused');
      await this.cancelPending(String(payment.id));
      return;
    }
    // UNKNOWN: leave schedule progression to next due attempt (1/5/15 min).
  }

  private async cancelPending(paymentId: string): Promise<void> {
    await this.schedules.update({ paymentId, status: 'PENDING' }, { status: 'CANCELLED' });
  }

  private async resolveCompleted(paymentRef: string, billerReference?: string): Promise<void> {
    const payment = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(PaymentEntity).findOne({ where: { paymentRef }, lock: { mode: 'pessimistic_write' } });
      if (!locked || locked.state !== PaymentState.UNKNOWN) return null;
      const now = new Date();
      locked.state = PaymentState.COMPLETED;
      locked.finalizedAt = now;
      locked.billerReference = billerReference ?? locked.billerReference;
      locked.failureReason = null;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id), fromState: PaymentState.UNKNOWN, toState: PaymentState.COMPLETED,
        triggerSource: 'REQUERY_CONFIRMED', actorId: 'SYSTEM', occurredAt: now,
      });
      const existing = await manager.getRepository(LedgerEntryEntity).findOne({ where: { paymentId: String(locked.id), entryType: LedgerEntryType.CAPTURE, bucket: LedgerBucket.HELD } as any });
      if (!existing) {
        const total = Money.parse(String(locked.totalAmount)).roundToCents();
        await manager.getRepository(LedgerEntryEntity).insert({
          walletId: String(locked.payerWalletId), paymentId: String(locked.id), entryType: LedgerEntryType.CAPTURE,
          bucket: LedgerBucket.HELD, amount: Money.zero().subtract(total).roundToCents().toString(), currency: 'EGP',
          referenceCode: locked.paymentRef, idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.CAPTURE}`.slice(0, 128), createdAt: now,
        });
      }
      const commission = Money.parse(String(locked.commissionAmount ?? '0')).roundToCents();
      if (locked.agentId && !commission.isZero()) {
        const rows = await manager.query(`SELECT id::text AS id FROM wallets WHERE account_id = $1`, [locked.agentId]);
        const agentWalletId = rows?.[0]?.id;
        const exists = await manager.getRepository(LedgerEntryEntity).findOne({ where: { paymentId: String(locked.id), entryType: LedgerEntryType.COMMISSION, bucket: LedgerBucket.AVAILABLE } as any });
        if (agentWalletId && !exists) {
          await manager.getRepository(LedgerEntryEntity).insert({
            walletId: String(agentWalletId), paymentId: String(locked.id), entryType: LedgerEntryType.COMMISSION,
            bucket: LedgerBucket.AVAILABLE, amount: commission.toString(), currency: 'EGP',
            referenceCode: locked.paymentRef, idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.COMMISSION}`.slice(0, 128), createdAt: now,
          });
        }
      }
      await manager.getRepository(AuditLogEntity).insert({
        actorId: null, actorType: ActorType.SYSTEM, action: AuditAction.ledgerCapture,
        targetTable: 'payments', targetId: locked.paymentRef, referenceCode: locked.paymentRef,
        triggerSource: 'REQUERY_CONFIRMED', reason: 'resolved by requery', beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }),
        afterJson: JSON.stringify({ state: PaymentState.COMPLETED }), createdAt: now,
      });
      return locked;
    });
    if (payment) {
      await this.notifications.enqueuePaymentOutcome({
        paymentRef,
        kind: 'COMPLETED',
        customerId: String(payment.customerId),
        payerId: String(payment.agentId ?? payment.customerId),
      }).catch(() => undefined);
    }
  }

  private async resolveFailed(paymentRef: string, reason: string): Promise<void> {
    const payment = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(PaymentEntity).findOne({ where: { paymentRef }, lock: { mode: 'pessimistic_write' } });
      if (!locked || locked.state !== PaymentState.UNKNOWN) return null;
      const now = new Date();
      locked.state = PaymentState.FAILED;
      locked.failureReason = reason;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id), fromState: PaymentState.UNKNOWN, toState: PaymentState.FAILED,
        triggerSource: 'REQUERY_REFUSED', actorId: 'SYSTEM', occurredAt: now,
      });
      const total = Money.parse(String(locked.totalAmount)).roundToCents();
      const released = await manager.getRepository(LedgerEntryEntity).findOne({ where: { paymentId: String(locked.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.HELD } as any });
      if (!released) {
        await manager.getRepository(LedgerEntryEntity).insert([
          { walletId: String(locked.payerWalletId), paymentId: String(locked.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.HELD, amount: Money.zero().subtract(total).roundToCents().toString(), currency: 'EGP', referenceCode: locked.paymentRef, idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128), createdAt: now },
          { walletId: String(locked.payerWalletId), paymentId: String(locked.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.AVAILABLE, amount: total.toString(), currency: 'EGP', referenceCode: locked.paymentRef, idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.RELEASE}:AVAILABLE`.slice(0, 128), createdAt: now },
        ]);
      }
      locked.state = PaymentState.REFUNDED;
      locked.finalizedAt = now;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id), fromState: PaymentState.FAILED, toState: PaymentState.REFUNDED,
        triggerSource: 'REQUERY_REFUND', actorId: 'SYSTEM', occurredAt: now,
      });
      await manager.getRepository(AuditLogEntity).insert({
        actorId: null, actorType: ActorType.SYSTEM, action: AuditAction.ledgerRelease,
        targetTable: 'payments', targetId: locked.paymentRef, referenceCode: locked.paymentRef,
        triggerSource: 'REQUERY_REFUSED', reason, beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }),
        afterJson: JSON.stringify({ state: PaymentState.REFUNDED }), createdAt: now,
      });
      return locked;
    });
    if (payment) {
      await this.notifications.enqueuePaymentOutcome({
        paymentRef,
        kind: 'FAILED',
        customerId: String(payment.customerId),
        payerId: String(payment.agentId ?? payment.customerId),
        reason,
      }).catch(() => undefined);
    }
  }
}
