import { createHmac, timingSafeEqual } from 'crypto';
import { Controller, Headers, HttpCode, Logger, Post, Req, UnauthorizedException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { Public } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { BillerCallbackEntity } from '../payments/entities/biller-callback.entity';
import { PaymentState } from '../payments/state/payment-state';
import { NotificationsService } from '../notifications/notifications.service';
import { Money } from '../../common/money/money';
import { ActorType, AuditAction, LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { PaymentTransitionEntity } from '../payments/entities/payment-transition.entity';
import { RequeryScheduleEntity } from '../payments/entities/requery-schedule.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';

interface RawBodyRequest { rawBody?: Buffer; body?: any; }

@ApiTags('Callbacks')
@Controller('callbacks')
export class BillerCallbacksController {
  private readonly logger = new Logger(BillerCallbacksController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  @Public()
  @Post('topupnet')
  @HttpCode(200)
  @ApiPaylinkEndpoint({
    summary: 'TopUpNet async payment callback (webhook)',
    description:
      'Public webhook endpoint called by TopUpNet to report final async payment outcome. ' +
      'Security/integrity: verifies HMAC-SHA256 signature from the X-Signature header over the RAW request body (rawBody). Invalid/missing signature is rejected (401) and audited. ' +
      'Idempotency/dedup: duplicate callbacks for the same paymentRef are safely ignored (200 ok=true, deduped=true) and do not double-post ledger effects. ' +
      'State handling: only UNKNOWN payments are resolved by callback; if a callback conflicts with an already-final payment state, the system records a discrepancy/audit conflict and returns deduped without mutating the final state. ' +
      'Unknown payment references return 404.',
    auth: 'public',
    errors: [401, 404],
  })
  @ApiHeader({ name: 'X-Signature', required: true, description: 'Hex HMAC-SHA256 signature of the raw request body using the TopUpNet callback secret.' })
  @ApiOkResponse({ description: 'Callback accepted (or safely deduped/conflict-recorded).', schema: { type: 'object', properties: { ok: { type: 'boolean', example: true }, deduped: { type: 'boolean', example: false } }, required: ['ok', 'deduped'] } })
  async topupNet(@Req() req: RawBodyRequest, @Headers() headers: Record<string, string | string[] | undefined>) {
    const raw = req.rawBody?.toString('utf8') ?? (typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    const secret = this.config.get<string>('billerCallback.hmacSecret') ?? process.env.BILLER_CALLBACK_HMAC_SECRET ?? '';
    const sig = this.header(headers, 'x-signature');
    if (!secret || !sig || !this.verify(raw, secret, sig)) {
      await this.auditSecurity('TOPUPNET_CALLBACK_INVALID_SIGNATURE', raw, sig);
      throw new UnauthorizedException('Invalid callback signature');
    }

    const payload = typeof req.body === 'object' && req.body ? req.body : JSON.parse(raw || '{}');
    const paymentRef = String(payload.paylinkReference ?? payload.paymentRef ?? payload.reference ?? '').trim();
    const status = String(payload.status ?? '').toUpperCase();
    if (!paymentRef) throw new NotFoundException('Unknown payment reference');

    const result = await this.dataSource.transaction(async (manager) => {
      const payment = await manager.getRepository(PaymentEntity).findOne({ where: { paymentRef }, lock: { mode: 'pessimistic_write' } });
      if (!payment) return { kind: 'NOT_FOUND' as const };
      const cbRepo = manager.getRepository(BillerCallbackEntity);
      const existing = await cbRepo.findOne({ where: { paymentRef } });
      if (existing) {
        this.logger.warn(`Duplicate TopUpNet callback ignored for ${paymentRef}`);
        return { kind: 'DUPLICATE' as const, payment };
      }
      await cbRepo.insert({ paymentRef, billerCode: 'TOPUPNET', callbackStatus: status || 'UNKNOWN', signatureValid: true, rawPayload: raw, receivedAt: new Date() });

      if (payment.state !== PaymentState.UNKNOWN) {
        if ((status === 'CONFIRMED' && payment.state === PaymentState.COMPLETED) || ((status === 'FAILED' || status === 'REFUSED') && (payment.state === PaymentState.FAILED || payment.state === PaymentState.REFUNDED))) {
          return { kind: 'ALREADY_FINAL' as const, payment };
        }
        await manager.query(
          `INSERT INTO reconciliation_discrepancies (settlement_file_id, payment_ref, biller_code, biller_reference, reason, details_json, status, created_at)
           VALUES (NULL, $1, 'TOPUPNET', $2, 'CONFLICTING_CALLBACK_FINAL_STATE', $3, 'OPEN', NOW())`,
          [paymentRef, payload.billerReference ?? null, JSON.stringify({ callbackStatus: status, currentState: payment.state })],
        ).catch(() => undefined);
        await manager.getRepository(AuditLogEntity).insert({ actorId: null, actorType: ActorType.SYSTEM, action: 'CALLBACK_CONFLICT_FLAGGED', targetTable: 'payments', targetId: paymentRef, referenceCode: paymentRef, triggerSource: 'TOPUPNET_CALLBACK', reason: `callback ${status} conflicts with ${payment.state}`, beforeJson: JSON.stringify({ state: payment.state }), afterJson: JSON.stringify({ callbackStatus: status }), createdAt: new Date() });
        return { kind: 'CONFLICT' as const, payment };
      }

      const now = new Date();
      if (status === 'CONFIRMED' || status === 'SUCCESS' || status === 'PAID') {
        payment.state = PaymentState.COMPLETED;
        payment.billerReference = payload.billerReference ?? payment.billerReference;
        payment.failureReason = null;
        payment.finalizedAt = now;
        await manager.getRepository(PaymentEntity).save(payment);
        await manager.getRepository(PaymentTransitionEntity).insert({ paymentId: String(payment.id), fromState: PaymentState.UNKNOWN, toState: PaymentState.COMPLETED, triggerSource: 'CALLBACK_CONFIRMED', actorId: 'SYSTEM', occurredAt: now });
        await this.captureAndCommission(manager, payment, now);
        await manager.getRepository(RequeryScheduleEntity).update({ paymentId: String(payment.id), status: 'PENDING' } as any, { status: 'CANCELLED' } as any);
        await manager.getRepository(AuditLogEntity).insert({ actorId: null, actorType: ActorType.SYSTEM, action: AuditAction.ledgerCapture, targetTable: 'payments', targetId: paymentRef, referenceCode: paymentRef, triggerSource: 'TOPUPNET_CALLBACK', reason: 'resolved by callback', beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }), afterJson: JSON.stringify({ state: PaymentState.COMPLETED }), createdAt: now });
        return { kind: 'COMPLETED' as const, payment };
      }
      if (status === 'FAILED' || status === 'REFUSED') {
        payment.state = PaymentState.FAILED;
        payment.failureReason = payload.failureReason ?? payload.errorMessage ?? 'biller refused';
        await manager.getRepository(PaymentEntity).save(payment);
        await manager.getRepository(PaymentTransitionEntity).insert({ paymentId: String(payment.id), fromState: PaymentState.UNKNOWN, toState: PaymentState.FAILED, triggerSource: 'CALLBACK_REFUSED', actorId: 'SYSTEM', occurredAt: now });
        await this.release(manager, payment, now);
        payment.state = PaymentState.REFUNDED;
        payment.finalizedAt = now;
        await manager.getRepository(PaymentEntity).save(payment);
        await manager.getRepository(PaymentTransitionEntity).insert({ paymentId: String(payment.id), fromState: PaymentState.FAILED, toState: PaymentState.REFUNDED, triggerSource: 'CALLBACK_REFUND', actorId: 'SYSTEM', occurredAt: now });
        await manager.getRepository(RequeryScheduleEntity).update({ paymentId: String(payment.id), status: 'PENDING' } as any, { status: 'CANCELLED' } as any);
        await manager.getRepository(AuditLogEntity).insert({ actorId: null, actorType: ActorType.SYSTEM, action: AuditAction.ledgerRelease, targetTable: 'payments', targetId: paymentRef, referenceCode: paymentRef, triggerSource: 'TOPUPNET_CALLBACK', reason: payment.failureReason, beforeJson: JSON.stringify({ state: PaymentState.UNKNOWN }), afterJson: JSON.stringify({ state: PaymentState.REFUNDED }), createdAt: now });
        return { kind: 'FAILED' as const, payment };
      }
      return { kind: 'IGNORED' as const, payment };
    });

    if (result.kind === 'NOT_FOUND') throw new NotFoundException('Unknown payment reference');
    if (result.kind === 'COMPLETED') await this.notifications.enqueuePaymentOutcome({ paymentRef, kind: 'COMPLETED', customerId: String((result as any).payment.customerId), payerId: String((result as any).payment.agentId ?? (result as any).payment.customerId) }).catch(() => undefined);
    if (result.kind === 'FAILED') await this.notifications.enqueuePaymentOutcome({ paymentRef, kind: 'FAILED', customerId: String((result as any).payment.customerId), payerId: String((result as any).payment.agentId ?? (result as any).payment.customerId), reason: (result as any).payment.failureReason ?? undefined }).catch(() => undefined);
    return { ok: true, deduped: result.kind === 'DUPLICATE' || result.kind === 'ALREADY_FINAL' || result.kind === 'CONFLICT' || result.kind === 'IGNORED' };
  }

  private async captureAndCommission(manager: any, payment: PaymentEntity, now: Date): Promise<void> {
    const repo = manager.getRepository(LedgerEntryEntity);
    const existing = await repo.findOne({ where: { paymentId: String(payment.id), entryType: LedgerEntryType.CAPTURE, bucket: LedgerBucket.HELD } as any });
    const total = Money.parse(String(payment.totalAmount)).roundToCents();
    if (!existing) await repo.insert({ walletId: String(payment.payerWalletId), paymentId: String(payment.id), entryType: LedgerEntryType.CAPTURE, bucket: LedgerBucket.HELD, amount: Money.zero().subtract(total).roundToCents().toString(), currency: 'EGP', referenceCode: payment.paymentRef, idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.CAPTURE}`.slice(0, 128), createdAt: now });
    const commission = Money.parse(String(payment.commissionAmount ?? '0')).roundToCents();
    if (payment.agentId && !commission.isZero()) {
      const exists = await repo.findOne({ where: { paymentId: String(payment.id), entryType: LedgerEntryType.COMMISSION, bucket: LedgerBucket.AVAILABLE } as any });
      const rows = await manager.query(`SELECT id::text AS id FROM wallets WHERE account_id = $1`, [payment.agentId]);
      const agentWalletId = rows?.[0]?.id;
      if (!exists && agentWalletId) await repo.insert({ walletId: String(agentWalletId), paymentId: String(payment.id), entryType: LedgerEntryType.COMMISSION, bucket: LedgerBucket.AVAILABLE, amount: commission.toString(), currency: 'EGP', referenceCode: payment.paymentRef, idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.COMMISSION}`.slice(0, 128), createdAt: now });
    }
  }

  private async release(manager: any, payment: PaymentEntity, now: Date): Promise<void> {
    const repo = manager.getRepository(LedgerEntryEntity);
    const existing = await repo.findOne({ where: { paymentId: String(payment.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.HELD } as any });
    if (existing) return;
    const total = Money.parse(String(payment.totalAmount)).roundToCents();
    await repo.insert([
      { walletId: String(payment.payerWalletId), paymentId: String(payment.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.HELD, amount: Money.zero().subtract(total).roundToCents().toString(), currency: 'EGP', referenceCode: payment.paymentRef, idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128), createdAt: now },
      { walletId: String(payment.payerWalletId), paymentId: String(payment.id), entryType: LedgerEntryType.RELEASE, bucket: LedgerBucket.AVAILABLE, amount: total.toString(), currency: 'EGP', referenceCode: payment.paymentRef, idempotencyKey: `${payment.paymentRef}:${LedgerEntryType.RELEASE}`.slice(0, 128), createdAt: now },
    ]);
  }

  private verify(raw: string, secret: string, signature: string): boolean {
    const expected = createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(signature).trim(), 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return timingSafeEqual(a, b);
  }

  private header(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
    const v = headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()];
    return Array.isArray(v) ? v[0] : v;
  }

  private async auditSecurity(action: string, raw: string, signature?: string): Promise<void> {
    try {
      await this.dataSource.query(
        `INSERT INTO audit_logs (actor_id, actor_type, action, target_table, target_id, reference_code, trigger_source, reason, before_json, after_json, created_at)
         VALUES (NULL, 'SYSTEM', $1, 'biller_callbacks', 'topupnet', NULL, 'TOPUPNET_CALLBACK', $2, NULL, $3, NOW())`,
        [action, 'invalid or missing signature', JSON.stringify({ signaturePresent: Boolean(signature), bodyHash: createHmac('sha256', 'audit').update(raw).digest('hex') })],
      );
    } catch (err) { this.logger.error(`Failed to audit invalid callback: ${String(err)}`); }
  }
}
