import { createHash } from 'crypto';
import { Injectable, Logger, Inject, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Money } from '../../common/money/money';
import { ActorType, AuditAction, LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { BillerEntity } from '../billing/entities/biller.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { PaymentState } from '../payments/state/payment-state';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { ReconciliationDiscrepancyEntity } from './entities/reconciliation-discrepancy.entity';
import { SettlementFileEntity } from './entities/settlement-file.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { EventBus } from '../worker/event-bus';

type SettlementRowStatus = 'PAID' | 'FAILED';

interface SettlementRow {
  paymentRef: string;
  status: SettlementRowStatus;
  amount?: string;
  billerReference?: string;
  line: number;
}

interface ParsedSettlementFile {
  rows: SettlementRow[];
  duplicates: Array<{ paymentRef: string; line: number; firstLine: number }>;
  malformed: Array<{ line: number; raw: string; reason: string }>;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    @InjectRepository(SettlementFileEntity) private readonly files: Repository<SettlementFileEntity>,
    @InjectRepository(ReconciliationDiscrepancyEntity) private readonly discrepancies: Repository<ReconciliationDiscrepancyEntity>,
    @InjectRepository(PaymentEntity) private readonly payments: Repository<PaymentEntity>,
    @InjectRepository(PaymentTransitionEntity) private readonly transitions: Repository<PaymentTransitionEntity>,
    @InjectRepository(BillerEntity) private readonly billers: Repository<BillerEntity>,
    @Optional() @Inject(EventBus) private readonly events?: EventBus,
  ) {}

  /**
   * Parse and apply a settlement file. Duplicate file hash is a safe no-op.
   * Completed payments are never auto-changed; discrepancies are recorded only.
   */
  async importSettlementFile(input: {
    billerCode: string;
    businessDate?: string;
    raw: string;
  }): Promise<{ status: string; duplicate: boolean; fileId?: string; summary: Record<string, number> }> {
    const billerCode = input.billerCode.toUpperCase();
    const fileHash = createHash('sha256').update(input.raw, 'utf8').digest('hex');
    const existing = await this.files.findOne({ where: { fileHash } });
    if (existing) {
      this.logger.warn(`Duplicate settlement file ignored for ${billerCode}: ${fileHash}`);
      return { status: 'DUPLICATE', duplicate: true, fileId: String(existing.id), summary: { duplicate: 1 } };
    }

    const biller = await this.billers.findOne({ where: { code: billerCode } });
    const parsed = this.parseFile(input.raw);
    const isInvalid = parsed.malformed.length > 0 && parsed.rows.length === 0;

    const file = await this.files.save(this.files.create({
      billerId: biller?.id ?? null,
      billerCode,
      fileHash,
      businessDate: input.businessDate ?? this.inferBusinessDate(input.raw),
      status: isInvalid ? 'INVALID' : 'PROCESSED',
      rawPayload: input.raw,
      receivedAt: new Date(),
      processedAt: new Date(),
      duplicate: false,
      resultSummaryJson: null,
    }));

    const summary = {
      rows: parsed.rows.length,
      duplicates: parsed.duplicates.length,
      malformed: parsed.malformed.length,
      resolvedCompleted: 0,
      resolvedFailed: 0,
      discrepancies: 0,
      unresolvedUnknown: 0,
    };

    if (isInvalid) {
      await this.flagMissingOrInvalid(file, 'SETTLEMENT_FILE_INVALID', `Settlement file invalid for ${billerCode}`);
      summary.discrepancies += 1;
      file.resultSummaryJson = JSON.stringify(summary);
      await this.files.save(file);
      await this.events?.publish({ type: 'reconciliation.imported', fileId: String(file.id), billerCode });
      return { status: 'INVALID', duplicate: false, fileId: String(file.id), summary };
    }

    for (const dup of parsed.duplicates) {
      await this.recordDiscrepancy(file, {
        paymentRef: dup.paymentRef,
        reason: 'DUPLICATE_SETTLEMENT_LINE',
        details: { line: dup.line, firstLine: dup.firstLine },
      });
      summary.duplicates += 1;
      summary.discrepancies += 1;
    }
    for (const bad of parsed.malformed) {
      await this.recordDiscrepancy(file, {
        paymentRef: null,
        reason: 'MALFORMED_SETTLEMENT_LINE',
        details: bad,
      });
      summary.discrepancies += 1;
    }

    const byRef = new Map<string, SettlementRow>();
    for (const row of parsed.rows) if (!byRef.has(row.paymentRef)) byRef.set(row.paymentRef, row);

    for (const row of byRef.values()) {
      const payment = await this.payments.findOne({ where: { paymentRef: row.paymentRef } });
      if (!payment) {
        await this.recordDiscrepancy(file, {
          paymentRef: row.paymentRef,
          billerReference: row.billerReference ?? null,
          reason: 'UNKNOWN_PAYMENT_REFERENCE',
          details: { line: row.line },
        });
        summary.discrepancies += 1;
        continue;
      }
      if (String((await this.billers.findOne({ where: { id: payment.billerId } }))?.code ?? billerCode) !== billerCode) {
        await this.recordDiscrepancy(file, { paymentRef: row.paymentRef, reason: 'BILLER_MISMATCH', details: { expected: billerCode } });
        summary.discrepancies += 1;
        continue;
      }

      if (payment.state === PaymentState.UNKNOWN) {
        if (row.status === 'PAID') {
          const mismatch = this.amountMismatch(payment, row.amount);
          if (mismatch) {
            await this.recordDiscrepancy(file, { paymentRef: row.paymentRef, reason: 'AMOUNT_MISMATCH', details: mismatch });
            summary.discrepancies += 1;
            continue;
          }
          await this.resolveUnknownAsCompleted(payment, row, file.id);
          summary.resolvedCompleted += 1;
        } else {
          await this.resolveUnknownAsFailed(payment, row, file.id, 'resolved: not received by biller');
          summary.resolvedFailed += 1;
        }
        continue;
      }

      if (payment.state === PaymentState.COMPLETED) {
        if (row.status === 'FAILED') {
          await this.recordDiscrepancy(file, {
            paymentRef: row.paymentRef,
            billerReference: row.billerReference ?? null,
            reason: 'COMPLETED_BUT_SETTLEMENT_FAILED',
            details: { line: row.line, amount: row.amount ?? null },
          });
          summary.discrepancies += 1;
          continue;
        }
        const mismatch = this.amountMismatch(payment, row.amount);
        if (mismatch || (row.billerReference && payment.billerReference && row.billerReference !== payment.billerReference)) {
          await this.recordDiscrepancy(file, {
            paymentRef: row.paymentRef,
            billerReference: row.billerReference ?? null,
            reason: 'COMPLETED_MISMATCH',
            details: { line: row.line, amount: row.amount ?? null, expectedAmount: payment.totalAmount, expectedBillerReference: payment.billerReference },
          });
          summary.discrepancies += 1;
        }
        continue;
      }

      if (payment.state === PaymentState.FAILED || payment.state === PaymentState.REFUNDED) {
        if (row.status === 'PAID') {
          await this.recordDiscrepancy(file, {
            paymentRef: row.paymentRef,
            billerReference: row.billerReference ?? null,
            reason: 'FAILED_BUT_SETTLED_PAID',
            details: { line: row.line, state: payment.state, amount: row.amount ?? null },
          });
          summary.discrepancies += 1;
        }
        continue;
      }
    }

    // Unknown absent from a valid file => not received by biller.
    if (file.businessDate) {
      const unresolvedUnknowns = await this.payments.find({
        where: { state: PaymentState.UNKNOWN, cairoBusinessDate: file.businessDate, billerId: biller?.id as any },
      });
      for (const payment of unresolvedUnknowns) {
        if (byRef.has(payment.paymentRef)) continue;
        await this.resolveUnknownAsFailed(payment, { paymentRef: payment.paymentRef, status: 'FAILED', line: -1 }, file.id, 'resolved: not received by biller');
        summary.resolvedFailed += 1;
        summary.unresolvedUnknown += 1;
      }
    }

    file.resultSummaryJson = JSON.stringify(summary);
    await this.files.save(file);
    await this.events?.publish({ type: 'reconciliation.imported', fileId: String(file.id), billerCode });
    return { status: 'PROCESSED', duplicate: false, fileId: String(file.id), summary };
  }

  private parseFile(raw: string): ParsedSettlementFile {
    const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
    const rows: SettlementRow[] = [];
    const duplicates: ParsedSettlementFile['duplicates'] = [];
    const malformed: ParsedSettlementFile['malformed'] = [];
    const seen = new Map<string, number>();

    for (let i = 0; i < lines.length; i += 1) {
      const lineNo = i + 1;
      const line = lines[i].trim();
      if (i === 0 && /payment_ref|paylinkreference|reference/i.test(line)) continue;
      const cols = line.split(',').map((c) => c.trim());
      const [paymentRef, statusRaw, amount, billerReference] = cols;
      if (!paymentRef || !statusRaw) {
        malformed.push({ line: lineNo, raw: line, reason: 'missing payment_ref or status' });
        continue;
      }
      const status = statusRaw.toUpperCase();
      if (status !== 'PAID' && status !== 'FAILED' && status !== 'REFUSED') {
        malformed.push({ line: lineNo, raw: line, reason: `invalid status ${statusRaw}` });
        continue;
      }
      const normalized: SettlementRow = {
        paymentRef,
        status: status === 'PAID' ? 'PAID' : 'FAILED',
        amount: amount || undefined,
        billerReference: billerReference || undefined,
        line: lineNo,
      };
      if (seen.has(paymentRef)) {
        duplicates.push({ paymentRef, line: lineNo, firstLine: seen.get(paymentRef)! });
        continue;
      }
      seen.set(paymentRef, lineNo);
      rows.push(normalized);
    }
    return { rows, duplicates, malformed };
  }

  private amountMismatch(payment: PaymentEntity, amount?: string): Record<string, string> | null {
    if (!amount) return null;
    try {
      const settled = Money.parse(amount).roundToCents();
      const expected = Money.parse(String(payment.totalAmount)).roundToCents();
      if (settled.toString() !== expected.toString()) {
        return { settled: settled.toString(), expected: expected.toString() };
      }
      return null;
    } catch {
      return { settled: amount, expected: String(payment.totalAmount), error: 'invalid amount' };
    }
  }

  private inferBusinessDate(raw: string): string | null {
    const m = raw.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    return m?.[1] ?? null;
  }

  private async flagMissingOrInvalid(file: SettlementFileEntity, reason: string, message: string): Promise<void> {
    await this.recordDiscrepancy(file, { paymentRef: null, reason, details: { message } });
    if (file.businessDate) {
      const biller = await this.billers.findOne({ where: { code: file.billerCode } });
      if (!biller) return;
      const unknowns = await this.payments.find({ where: { state: PaymentState.UNKNOWN, cairoBusinessDate: file.businessDate, billerId: biller.id as any } });
      for (const payment of unknowns) {
        await this.recordDiscrepancy(file, {
          paymentRef: payment.paymentRef,
          reason: 'UNKNOWN_STILL_HELD_FILE_INVALID',
          details: { message },
        });
      }
    }
  }

  private async recordDiscrepancy(
    file: SettlementFileEntity,
    input: { paymentRef: string | null; reason: string; details?: unknown; billerReference?: string | null },
  ): Promise<void> {
    await this.discrepancies.save(this.discrepancies.create({
      settlementFileId: String(file.id),
      paymentRef: input.paymentRef,
      billerCode: file.billerCode,
      billerReference: input.billerReference ?? null,
      reason: input.reason,
      detailsJson: input.details ? JSON.stringify(input.details) : null,
      status: 'OPEN',
      createdAt: new Date(),
    }));
  }

  private async resolveUnknownAsCompleted(payment: PaymentEntity, row: SettlementRow, fileId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(PaymentEntity).findOne({ where: { id: payment.id }, lock: { mode: 'pessimistic_write' } });
      if (!locked || locked.state !== PaymentState.UNKNOWN) return;
      const now = new Date();
      locked.state = PaymentState.COMPLETED;
      locked.billerReference = row.billerReference ?? locked.billerReference;
      locked.finalizedAt = now;
      locked.failureReason = null;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id),
        fromState: PaymentState.UNKNOWN,
        toState: PaymentState.COMPLETED,
        triggerSource: 'SETTLEMENT_PAID',
        actorId: 'SYSTEM',
        occurredAt: now,
      });
      await manager.getRepository(ReconciliationDiscrepancyEntity).save(manager.getRepository(ReconciliationDiscrepancyEntity).create({
        settlementFileId: String(fileId),
        paymentRef: locked.paymentRef,
        billerCode: (await manager.getRepository(BillerEntity).findOne({ where: { id: locked.billerId } }))?.code ?? 'UNKNOWN',
        billerReference: row.billerReference ?? locked.billerReference,
        reason: 'RESOLVED_BY_SETTLEMENT_PAID',
        detailsJson: JSON.stringify({ status: 'resolved by settlement', line: row.line }),
        status: 'RESOLVED',
        createdAt: now,
      }));
      // Commission on completion (once). Held amount captured.
      const commission = Money.parse(String(locked.commissionAmount));
      await this.postLedger(manager, String(locked.id), locked, now);
      await manager.getRepository(AuditLogEntity).insert({
        actorId: null,
        actorType: ActorType.SYSTEM,
        action: AuditAction.ledgerCapture,
        targetTable: 'payments',
        targetId: locked.paymentRef,
        referenceCode: locked.paymentRef,
        triggerSource: 'SETTLEMENT_PAID',
        reason: 'resolved by settlement',
        beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }),
        afterJson: JSON.stringify({ state: PaymentState.COMPLETED, amount: locked.totalAmount, commission: commission.toString() }),
        createdAt: now,
      });
    });
    await this.notifications.enqueuePaymentOutcome({
      paymentRef: payment.paymentRef,
      kind: 'COMPLETED',
      customerId: String(payment.customerId),
      payerId: String(payment.agentId ?? payment.customerId),
    }).catch(() => undefined);
  }

  private async postLedger(manager: any, paymentId: string, payment: PaymentEntity, now: Date): Promise<void> {
    const repo = manager.getRepository(LedgerEntryEntity);
    const existing = await repo.findOne({ where: { paymentId, entryType: LedgerEntryType.CAPTURE, bucket: LedgerBucket.HELD } as any });
    if (existing) return; // already captured
    const total = Money.parse(String(payment.totalAmount)).roundToCents();
    await repo.insert({
      walletId: String(payment.payerWalletId),
      paymentId,
      entryType: LedgerEntryType.CAPTURE,
      bucket: LedgerBucket.HELD,
      amount: Money.zero().subtract(total).roundToCents().toString(),
      currency: 'EGP',
      referenceCode: payment.paymentRef,
      idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.CAPTURE}`.slice(0, 128),
      createdAt: now,
    });
    const commission = Money.parse(String(payment.commissionAmount ?? '0')).roundToCents();
    if (payment.agentId && !commission.isZero()) {
      const rows = await manager.query(`SELECT id::text AS id FROM wallets WHERE account_id = $1`, [payment.agentId]);
      const agentWalletId = rows?.[0]?.id;
      if (agentWalletId) {
        const exists = await repo.findOne({ where: { paymentId, entryType: LedgerEntryType.COMMISSION, bucket: LedgerBucket.AVAILABLE } as any });
        if (!exists) {
          await repo.insert({
            walletId: String(agentWalletId),
            paymentId,
            entryType: LedgerEntryType.COMMISSION,
            bucket: LedgerBucket.AVAILABLE,
            amount: commission.toString(),
            currency: 'EGP',
            referenceCode: payment.paymentRef,
            idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.COMMISSION}`.slice(0, 128),
            createdAt: now,
          });
        }
      }
    }
  }

  private async resolveUnknownAsFailed(payment: PaymentEntity, row: SettlementRow, fileId: string, reason: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const locked = await manager.getRepository(PaymentEntity).findOne({ where: { id: payment.id }, lock: { mode: 'pessimistic_write' } });
      if (!locked || locked.state !== PaymentState.UNKNOWN) return;
      const now = new Date();
      locked.state = PaymentState.FAILED;
      locked.failureReason = reason;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id),
        fromState: PaymentState.UNKNOWN,
        toState: PaymentState.FAILED,
        triggerSource: 'SETTLEMENT_NOT_RECEIVED',
        actorId: 'SYSTEM',
        occurredAt: now,
      });
      // release hold then refund
      const repo = manager.getRepository(LedgerEntryEntity);
      const released = await repo.findOne({ where: { paymentId: String(locked.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.HELD } as any });
      const total = Money.parse(String(locked.totalAmount)).roundToCents();
      if (!released) {
        await repo.insert([
          {
            walletId: String(locked.payerWalletId),
            paymentId: String(locked.id),
            entryType: LedgerEntryType.RELEASE,
            bucket: LedgerBucket.HELD,
            amount: Money.zero().subtract(total).roundToCents().toString(),
            currency: 'EGP',
            referenceCode: locked.paymentRef,
            idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128),
            createdAt: now,
          },
          {
            walletId: String(locked.payerWalletId),
            paymentId: String(locked.id),
            entryType: LedgerEntryType.RELEASE,
            bucket: LedgerBucket.AVAILABLE,
            amount: total.toString(),
            currency: 'EGP',
            referenceCode: locked.paymentRef,
            idempotencyKey: `${locked.paymentRef}:${LedgerEntryType.RELEASE}:AVAILABLE`.slice(0, 128),
            createdAt: now,
          },
        ]);
      }
      locked.state = PaymentState.REFUNDED;
      locked.finalizedAt = now;
      await manager.getRepository(PaymentEntity).save(locked);
      await manager.getRepository(PaymentTransitionEntity).insert({
        paymentId: String(locked.id),
        fromState: PaymentState.FAILED,
        toState: PaymentState.REFUNDED,
        triggerSource: 'SETTLEMENT_REFUND',
        actorId: 'SYSTEM',
        occurredAt: now,
      });
      await manager.getRepository(ReconciliationDiscrepancyEntity).save(manager.getRepository(ReconciliationDiscrepancyEntity).create({
        settlementFileId: String(fileId),
        paymentRef: locked.paymentRef,
        billerCode: (await manager.getRepository(BillerEntity).findOne({ where: { id: locked.billerId } }))?.code ?? 'UNKNOWN',
        billerReference: row.billerReference ?? locked.billerReference,
        reason: 'RESOLVED_NOT_RECEIVED_BY_BILLER',
        detailsJson: JSON.stringify({ status: reason, line: row.line }),
        status: 'RESOLVED',
        createdAt: now,
      }));
      await manager.getRepository(AuditLogEntity).insert({
        actorId: null,
        actorType: ActorType.SYSTEM,
        action: AuditAction.ledgerRelease,
        targetTable: 'payments',
        targetId: locked.paymentRef,
        referenceCode: locked.paymentRef,
        triggerSource: 'SETTLEMENT_NOT_RECEIVED',
        reason,
        beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }),
        afterJson: JSON.stringify({ state: PaymentState.REFUNDED, amount: locked.totalAmount }),
        createdAt: now,
      });
    });
    await this.notifications.enqueuePaymentOutcome({
      paymentRef: payment.paymentRef,
      kind: 'FAILED',
      customerId: String(payment.customerId),
      payerId: String(payment.agentId ?? payment.customerId),
      reason,
    }).catch(() => undefined);
  }
}
