import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Money } from '../../common/money/money';
import { ActorType, LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { cairoBusinessDate } from '../../common/time/cairo';
import { generateNetCoBatch } from '../../biller-integration/providers/netco/netco-csv.generator';
import { parseNetCoResultFile } from '../../biller-integration/providers/netco/netco-result.parser';
import {
  NetCoBatchEntry,
  NetCoResultLine,
  NetCoResultReport,
} from '../../biller-integration/providers/netco/netco.contract';
import { toMinorUnits } from '../../biller-integration/shared/money/egp-minor-units';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';
import { BillerEntity } from '../billing/entities/biller.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { RequeryScheduleEntity } from '../payments/entities/requery-schedule.entity';
import { calculateCommission } from '../payments/orchestration/payment-orchestration';
import { PaymentState } from '../payments/state/payment-state';
import { ReconciliationDiscrepancyEntity } from './entities/reconciliation-discrepancy.entity';

export interface NetCoBatchUploadResult {
  batchFileName: string;
  businessDate: string;
  paymentCount: number;
  csv: string;
}

export interface NetCoResultSummary {
  paid: number;
  refused: number;
  alreadyResolved: number;
  skipped: number;
  unresolved: number;
  duplicates: number;
  malformed: number;
  unknown: number;
}

type ResolveOutcome = 'paid' | 'refused' | 'alreadyResolved' | 'skipped';

interface ResolveResult {
  outcome: ResolveOutcome;
  payment?: PaymentEntity;
}

/**
 * NetCo daily batch flow (FR-15 / FR-26):
 * - upload: move FundsHeld NetCo payments to SentToBiller and emit the CSV
 * - results: resolve SentToBiller payments from NetCo's next-morning result file
 *
 * Missing, duplicate or malformed result lines are only flagged; they are
 * never refunded automatically.
 */
@Injectable()
export class NetCoBatchService {
  private readonly logger = new Logger(NetCoBatchService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async uploadBatch(billerCode: string, businessDate?: string): Promise<NetCoBatchUploadResult> {
    const code = billerCode.trim().toUpperCase();
    const date = businessDate ?? cairoBusinessDate(new Date());
    const biller = await this.billerByCode(code);
    const payments = await this.pendingPayments(biller.id, date);
    const batchFileName = `${code}-BATCH-${date}.csv`;
    const entries: NetCoBatchEntry[] = payments.map((payment) => ({
      paylinkReference: payment.paymentRef,
      quoteId: payment.quoteId ?? '',
      subscriberIdentifier: payment.subscriberIdentifier,
      amountPiasters: toMinorUnits(Money.parse(payment.principalAmount).roundToCents().toString()),
      currency: payment.currency,
      createdAt: payment.createdAt.toISOString(),
    }));
    const csv = generateNetCoBatch(entries);

    let uploaded = 0;
    if (payments.length > 0) {
      uploaded = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(PaymentEntity);
        const now = new Date();
        let count = 0;
        for (const candidate of payments) {
          const payment = await repo.findOne({
            where: { id: candidate.id },
            lock: { mode: 'pessimistic_write' },
          });
          if (!payment || payment.state !== PaymentState.FUNDS_HELD) continue;
          const before = payment.state;
          payment.state = PaymentState.SENT_TO_BILLER;
          if (!payment.billerReference) payment.billerReference = batchFileName;
          await repo.save(payment);
          await manager.getRepository(PaymentTransitionEntity).insert({
            paymentId: String(payment.id),
            fromState: before,
            toState: PaymentState.SENT_TO_BILLER,
            triggerSource: 'NETCO_BATCH_UPLOAD',
            actorId: 'SYSTEM',
            occurredAt: now,
          });
          await manager.getRepository(AuditLogEntity).insert({
            actorId: null,
            actorType: ActorType.SYSTEM,
            action: 'NETCO_BATCH_UPLOADED',
            targetTable: 'payments',
            targetId: payment.paymentRef,
            referenceCode: payment.paymentRef,
            triggerSource: 'NETCO_BATCH_UPLOAD',
            reason: `daily NetCo batch ${batchFileName}`,
            beforeJson: JSON.stringify({ state: before }),
            afterJson: JSON.stringify({ state: payment.state, batchFileName }),
            createdAt: now,
          });
          count += 1;
        }
        return count;
      });
    }

    return { batchFileName, businessDate: date, paymentCount: uploaded, csv };
  }

  async importResults(billerCode: string, raw: string, businessDate?: string): Promise<NetCoResultSummary> {
    const code = billerCode.trim().toUpperCase();
    const biller = await this.billerByCode(code);
    const expected = await this.sentPayments(biller.id);
    // The canonical result format (paylinkReference,status,billerReference,
    // amountPiasters) is biller-agnostic; statuses are normalized by the parser.
    const report = parseNetCoResultFile(raw, expected.map((payment) => payment.paymentRef));
    const summary: NetCoResultSummary = {
      paid: 0,
      refused: 0,
      alreadyResolved: 0,
      skipped: 0,
      unresolved: report.unresolved.length,
      duplicates: report.duplicates.length,
      malformed: report.malformed.length,
      unknown: report.unknown.length,
    };

    for (const line of report.paid) {
      const result = await this.resolve(line, 'PAID', biller);
      if (result.outcome === 'paid') {
        summary.paid += 1;
        await this.notify(result.payment, 'COMPLETED');
      } else if (result.outcome === 'alreadyResolved') {
        summary.alreadyResolved += 1;
      } else {
        summary.skipped += 1;
      }
    }

    for (const line of report.refused) {
      const result = await this.resolve(line, 'REFUSED', biller);
      if (result.outcome === 'refused') {
        summary.refused += 1;
        await this.notify(result.payment, 'FAILED');
      } else if (result.outcome === 'alreadyResolved') {
        summary.alreadyResolved += 1;
      } else {
        summary.skipped += 1;
      }
    }

    await this.flagDiscrepancies(report, code, businessDate);
    return summary;
  }

  private async pendingPayments(billerId: string, date: string): Promise<PaymentEntity[]> {
    return this.dataSource.getRepository(PaymentEntity).find({
      where: { billerId, state: PaymentState.FUNDS_HELD, cairoBusinessDate: date },
      order: { id: 'ASC' },
    });
  }

  private async sentPayments(billerId: string): Promise<PaymentEntity[]> {
    return this.dataSource.getRepository(PaymentEntity).find({
      where: { billerId, state: PaymentState.SENT_TO_BILLER },
    });
  }

  private async billerByCode(code: string): Promise<BillerEntity> {
    const biller = await this.dataSource
      .getRepository(BillerEntity)
      .findOne({ where: { code } });
    if (!biller) throw new NotFoundException(`Biller not found: ${code}`);
    return biller;
  }

  private async resolve(
    line: NetCoResultLine,
    status: 'PAID' | 'REFUSED',
    biller: BillerEntity,
  ): Promise<ResolveResult> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(PaymentEntity);
      const payment = await repo.findOne({
        where: { paymentRef: line.paylinkReference },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) return { outcome: 'skipped' };
      // A result file for one biller must never resolve another biller's payment.
      if (String(payment.billerId) !== String(biller.id)) return { outcome: 'skipped', payment };
      if (
        payment.state === PaymentState.COMPLETED ||
        payment.state === PaymentState.REFUNDED ||
        payment.state === PaymentState.REJECTED
      ) {
        return { outcome: 'alreadyResolved', payment };
      }
      if (payment.state !== PaymentState.SENT_TO_BILLER) return { outcome: 'skipped', payment };

      if (line.amountPiasters !== undefined) {
        const expectedPiasters = toMinorUnits(
          Money.parse(payment.principalAmount).roundToCents().toString(),
        );
        if (line.amountPiasters !== expectedPiasters) {
          await this.recordDiscrepancy(manager, {
            billerCode: biller.code,
            paymentRef: payment.paymentRef,
            billerReference: line.billerReference ?? null,
            reason: `${biller.code}_RESULT_AMOUNT_MISMATCH`,
            details: {
              line: line.lineNumber,
              expectedPiasters,
              receivedPiasters: line.amountPiasters,
            },
          });
          return { outcome: 'skipped', payment };
        }
      }

      const now = new Date();
      if (status === 'PAID') {
        const commission = calculateCommission(
          Money.parse(payment.serviceFee),
          Boolean(payment.agentId),
        );
        payment.state = PaymentState.COMPLETED;
        payment.commissionAmount = commission.toString();
        payment.billerReference = line.billerReference ?? payment.billerReference;
        payment.failureReason = null;
        payment.finalizedAt = now;
        await repo.save(payment);
        await manager.getRepository(PaymentTransitionEntity).insert({
          paymentId: String(payment.id),
          fromState: PaymentState.SENT_TO_BILLER,
          toState: PaymentState.COMPLETED,
          triggerSource: 'BATCH_RESULT_PAID',
          actorId: 'SYSTEM',
          occurredAt: now,
        });
        await this.captureAndCommission(manager, payment, commission, now);
        await this.cancelRequery(manager, payment, now);
        await this.audit(manager, payment, 'BATCH_RESULT_PAID', now, {
          state: PaymentState.SENT_TO_BILLER,
        }, { state: PaymentState.COMPLETED, commission: commission.toString() });
        return { outcome: 'paid', payment };
      }

      payment.state = PaymentState.FAILED;
      payment.failureReason = `biller refused (${biller.code} result file)`;
      await repo.save(payment);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(payment.id),
        fromState: PaymentState.SENT_TO_BILLER,
        toState: PaymentState.FAILED,
        triggerSource: 'BATCH_RESULT_REFUSED',
        actorId: 'SYSTEM',
        occurredAt: now,
      });
      await this.releaseHold(manager, payment, now);
      payment.state = PaymentState.REFUNDED;
      payment.finalizedAt = now;
      await repo.save(payment);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(payment.id),
        fromState: PaymentState.FAILED,
        toState: PaymentState.REFUNDED,
        triggerSource: 'BATCH_RESULT_REFUND',
        actorId: 'SYSTEM',
        occurredAt: now,
      });
      await this.cancelRequery(manager, payment, now);
      await this.audit(manager, payment, 'BATCH_RESULT_REFUSED', now, {
        state: PaymentState.SENT_TO_BILLER,
      }, { state: PaymentState.REFUNDED });
      return { outcome: 'refused', payment };
    });
  }

  private async captureAndCommission(
    manager: EntityManager,
    payment: PaymentEntity,
    commission: Money,
    now: Date,
  ): Promise<void> {
    const repo = manager.getRepository(LedgerEntryEntity);
    const total = Money.parse(payment.totalAmount).roundToCents();
    const existing = await repo.findOne({
      where: {
        paymentId: String(payment.id),
        entryType: LedgerEntryType.CAPTURE,
        bucket: LedgerBucket.HELD,
      } as never,
    });
    if (!existing) {
      await repo.insert({
        walletId: String(payment.payerWalletId),
        paymentId: String(payment.id),
        entryType: LedgerEntryType.CAPTURE,
        bucket: LedgerBucket.HELD,
        amount: Money.zero().subtract(total).roundToCents().toString(),
        currency: 'EGP',
        referenceCode: payment.paymentRef,
        idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.CAPTURE}`.slice(0, 128),
        createdAt: now,
      });
    }

    if (!payment.agentId || commission.isZero()) return;
    const commissionExists = await repo.findOne({
      where: {
        paymentId: String(payment.id),
        entryType: LedgerEntryType.COMMISSION,
        bucket: LedgerBucket.AVAILABLE,
      } as never,
    });
    if (commissionExists) return;
    const rows = (await manager.query(
      'SELECT id::text AS id FROM wallets WHERE account_id = $1',
      [payment.agentId],
    )) as Array<{ id: string }>;
    const agentWalletId = rows?.[0]?.id;
    if (!agentWalletId) return;
    await repo.insert({
      walletId: agentWalletId,
      paymentId: String(payment.id),
      entryType: LedgerEntryType.COMMISSION,
      bucket: LedgerBucket.AVAILABLE,
      amount: commission.toString(),
      currency: 'EGP',
      referenceCode: payment.paymentRef,
      idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.COMMISSION}`.slice(0, 128),
      createdAt: now,
    });
  }

  private async releaseHold(
    manager: EntityManager,
    payment: PaymentEntity,
    now: Date,
  ): Promise<void> {
    const repo = manager.getRepository(LedgerEntryEntity);
    const existing = await repo.findOne({
      where: {
        paymentId: String(payment.id),
        entryType: LedgerEntryType.RELEASE,
        bucket: LedgerBucket.HELD,
      } as never,
    });
    if (existing) return;
    const total = Money.parse(payment.totalAmount).roundToCents();
    await repo.insert([
      {
        walletId: String(payment.payerWalletId),
        paymentId: String(payment.id),
        entryType: LedgerEntryType.RELEASE,
        bucket: LedgerBucket.HELD,
        amount: Money.zero().subtract(total).roundToCents().toString(),
        currency: 'EGP',
        referenceCode: payment.paymentRef,
        idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128),
        createdAt: now,
      },
      {
        walletId: String(payment.payerWalletId),
        paymentId: String(payment.id),
        entryType: LedgerEntryType.RELEASE,
        bucket: LedgerBucket.AVAILABLE,
        amount: total.toString(),
        currency: 'EGP',
        referenceCode: payment.paymentRef,
        idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128),
        createdAt: now,
      },
    ]);
  }

  private async cancelRequery(
    manager: EntityManager,
    payment: PaymentEntity,
    now: Date,
  ): Promise<void> {
    void now;
    await manager
      .getRepository(RequeryScheduleEntity)
      .update(
        { paymentId: String(payment.id), status: 'PENDING' } as never,
        { status: 'CANCELLED' } as never,
      );
  }

  private async audit(
    manager: EntityManager,
    payment: PaymentEntity,
    action: string,
    now: Date,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): Promise<void> {
    await manager.getRepository(AuditLogEntity).insert({
      actorId: null,
      actorType: ActorType.SYSTEM,
      action,
      targetTable: 'payments',
      targetId: payment.paymentRef,
      referenceCode: payment.paymentRef,
      triggerSource: 'NETCO_RESULT_FILE',
      reason: 'resolved from NetCo result file',
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(after),
      createdAt: now,
    });
  }

  private async notify(payment: PaymentEntity | undefined, kind: 'COMPLETED' | 'FAILED'): Promise<void> {
    if (!payment) return;
    await this.notifications
      .enqueuePaymentOutcome({
        paymentRef: payment.paymentRef,
        kind,
        customerId: String(payment.customerId),
        payerId: String(payment.agentId ?? payment.customerId),
        ...(kind === 'FAILED' ? { reason: payment.failureReason ?? undefined } : {}),
      })
      .catch((error: unknown) => this.logger.warn(`Batch result notification failed: ${String(error)}`));
  }

  private async flagDiscrepancies(
    report: NetCoResultReport,
    billerCode: string,
    businessDate?: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      for (const item of report.unresolved) {
        await this.recordDiscrepancy(manager, {
          billerCode,
          paymentRef: item.paylinkReference,
          reason: `${billerCode}_RESULT_${item.reason}`,
          details: { businessDate: businessDate ?? null },
        });
      }
      for (const item of report.duplicates) {
        await this.recordDiscrepancy(manager, {
          billerCode,
          paymentRef: item.line.paylinkReference,
          billerReference: item.line.billerReference ?? null,
          reason: `${billerCode}_RESULT_DUPLICATE_LINE`,
          details: { line: item.line.lineNumber, firstLine: item.firstLineNumber },
        });
      }
      for (const item of report.malformed) {
        await this.recordDiscrepancy(manager, {
          billerCode,
          reason: `${billerCode}_RESULT_MALFORMED_LINE`,
          details: { line: item.lineNumber, raw: item.raw, parseError: item.reason },
        });
      }
      for (const item of report.unknown) {
        await this.recordDiscrepancy(manager, {
          billerCode,
          paymentRef: item.paylinkReference,
          billerReference: item.billerReference ?? null,
          reason: `${billerCode}_RESULT_UNKNOWN_REFERENCE`,
          details: { line: item.lineNumber, status: item.status },
        });
      }
    });
  }

  private async recordDiscrepancy(
    manager: EntityManager,
    input: {
      billerCode: string;
      paymentRef?: string | null;
      billerReference?: string | null;
      reason: string;
      details?: unknown;
    },
  ): Promise<void> {
    await manager.getRepository(ReconciliationDiscrepancyEntity).insert({
      settlementFileId: null,
      paymentRef: input.paymentRef ?? null,
      billerCode: input.billerCode,
      billerReference: input.billerReference ?? null,
      reason: input.reason,
      detailsJson: input.details === undefined ? null : JSON.stringify(input.details),
      status: 'OPEN',
      createdAt: new Date(),
    });
  }
}
