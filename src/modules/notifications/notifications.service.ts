import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Repository } from 'typeorm';
import Redis from 'ioredis';
import { NotificationEntity, NotificationKind } from './entities/notification.entity';
import { NOTIFICATION_PROVIDER, NotificationProvider } from './notification-provider';
import { ConsoleNotificationProvider } from './providers/console-notification.provider';
import { REDIS_CLIENT } from '../worker/redis.tokens';
import { EventBus } from '../worker/event-bus';

export const NOTIFICATION_RETRY_DELAYS_SECONDS = [10, 45, 150] as const; // then give up

function configuredRetryDelays(): readonly number[] {
  const raw = process.env.NOTIFICATION_RETRY_DELAYS_SECONDS;
  if (!raw) return NOTIFICATION_RETRY_DELAYS_SECONDS;
  const delays = raw
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value) && value >= 0);
  return delays.length > 0 ? delays : NOTIFICATION_RETRY_DELAYS_SECONDS;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly provider: NotificationProvider;
  private readonly retryDelaysSeconds = configuredRetryDelays();

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(NotificationEntity)
    private readonly notifications: Repository<NotificationEntity>,
    @Optional() @Inject(NOTIFICATION_PROVIDER) provider?: NotificationProvider,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis,
    @Optional() @Inject(EventBus) private readonly events?: EventBus,
  ) {
    this.provider = provider ?? new ConsoleNotificationProvider();
  }

  async enqueuePaymentOutcome(input: {
    paymentRef: string;
    kind: NotificationKind;
    customerId: string;
    payerId: string;
    reason?: string;
  }): Promise<void> {
    try {
      const payment = await this.loadPayment(input.paymentRef);
      if (!payment) return;

      const rows = this.buildRows(payment, input);
      for (const row of rows) {
        await this.notifications
          .createQueryBuilder()
          .insert()
          .into(NotificationEntity)
          .values(row)
          .orIgnore()
          .execute();
      }
      await this.pushDueToRedis();
      await this.events?.publish({ type: 'notification.due', notificationId: 'batch' });
    } catch (err) {
      // FR-22/23: notification failure must never affect payment state.
      this.logger.error(`Failed to enqueue notifications for ${input.paymentRef}: ${String(err)}`);
    }
  }

  async processDue(limit = 50): Promise<number> {
    const due = await this.notifications.find({
      where: { status: 'PENDING', nextAttemptAt: LessThanOrEqual(new Date()) },
      order: { nextAttemptAt: 'ASC', id: 'ASC' },
      take: limit,
    });
    let processed = 0;
    for (const row of due) {
      await this.deliver(row);
      processed += 1;
    }
    return processed;
  }

  /** Rebuild Redis delivery queue from PG (source of truth). */
  async rebuildQueueFromDb(): Promise<number> {
    return this.pushDueToRedis();
  }

  private async deliver(row: NotificationEntity): Promise<void> {
    const message = this.messageFor(row);
    const mobile = await this.lookupMobile(row.recipientAccountId);
    try {
      await this.provider.send({
        channel: row.channel,
        kind: row.kind,
        recipientType: row.recipientType,
        recipientAccountId: row.recipientAccountId,
        mobileNumber: mobile,
        paymentRef: row.paymentRef,
        message,
      });
      row.status = 'SENT';
      row.sentAt = new Date();
      row.lastError = null;
      row.attemptCount = row.attemptCount + 1;
      row.updatedAt = new Date();
      await this.notifications.save(row);
    } catch (err) {
      const attempts = row.attemptCount + 1;
      const delay = this.retryDelaysSeconds[attempts - 1] ?? null;
      row.attemptCount = attempts;
      row.lastError = err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500);
      row.updatedAt = new Date();
      if (delay === null) {
        row.status = 'UNDELIVERED';
        row.nextAttemptAt = new Date();
        this.logger.warn(`Notification ${row.id} undelivered after ${attempts} attempts: ${row.lastError}`);
      } else {
        row.status = 'PENDING';
        row.nextAttemptAt = new Date(Date.now() + delay * 1000);
      }
      await this.notifications.save(row);
      if (row.status === 'PENDING') await this.pushOneToRedis(row);
    }
  }

  private async loadPayment(paymentRef: string): Promise<any | null> {
    const rows = await this.dataSource.query(
      `SELECT p.id::text AS id, p.payment_ref, p.customer_id::text AS customer_id,
              p.agent_id::text AS agent_id, p.state, p.failure_reason,
              p.total_amount::text AS total_amount, b.code AS biller_code
         FROM payments p
         LEFT JOIN billers b ON b.id = p.biller_id
        WHERE p.payment_ref = $1
        LIMIT 1`,
      [paymentRef],
    );
    return rows?.[0] ?? null;
  }

  private buildRows(payment: any, input: { paymentRef: string; kind: NotificationKind; reason?: string }): Partial<NotificationEntity>[] {
    const base = {
      paymentId: String(payment.id),
      paymentRef: input.paymentRef,
      kind: input.kind,
      status: 'PENDING' as const,
      attemptCount: 0,
      maxAttempts: 4,
      nextAttemptAt: new Date(),
      lastError: null,
      payloadJson: JSON.stringify({
        paymentRef: input.paymentRef,
        kind: input.kind,
        totalAmount: payment.total_amount,
        billerCode: payment.biller_code,
        reason: input.reason ?? payment.failure_reason ?? null,
      }),
      createdAt: new Date(),
      updatedAt: new Date(),
      sentAt: null,
    };

    const rows: Partial<NotificationEntity>[] = [
      {
        ...base,
        recipientType: 'CUSTOMER',
        recipientAccountId: String(payment.customer_id),
        channel: 'SMS',
        dedupeKey: `${input.paymentRef}:${input.kind}:CUSTOMER:${payment.customer_id}:SMS`,
      },
    ];

    if (payment.agent_id) {
      rows.push(
        {
          ...base,
          recipientType: 'AGENT',
          recipientAccountId: String(payment.agent_id),
          channel: 'SMS',
          dedupeKey: `${input.paymentRef}:${input.kind}:AGENT:${payment.agent_id}:SMS`,
        },
        {
          ...base,
          recipientType: 'AGENT',
          recipientAccountId: String(payment.agent_id),
          channel: 'PUSH',
          dedupeKey: `${input.paymentRef}:${input.kind}:AGENT:${payment.agent_id}:PUSH`,
        },
      );
    }
    return rows;
  }

  private messageFor(row: NotificationEntity): string {
    if (row.kind === 'COMPLETED') return `PayLink: payment ${row.paymentRef} completed successfully.`;
    return `PayLink: payment ${row.paymentRef} failed.${row.lastError ? '' : ''}`;
  }

  private async lookupMobile(accountId: string | null): Promise<string | null> {
    if (!accountId) return null;
    try {
      const rows = await this.dataSource.query(`SELECT mobile_number FROM accounts WHERE id = $1 LIMIT 1`, [accountId]);
      return rows?.[0]?.mobile_number ?? null;
    } catch {
      return null;
    }
  }

  private async pushDueToRedis(): Promise<number> {
    if (!this.redis) return 0;
    const pending = await this.notifications.find({ where: { status: 'PENDING' }, order: { nextAttemptAt: 'ASC' }, take: 500 });
    for (const row of pending) await this.pushOneToRedis(row);
    return pending.length;
  }

  private async pushOneToRedis(row: NotificationEntity): Promise<void> {
    if (!this.redis) return;
    const delayMs = Math.max(0, row.nextAttemptAt.getTime() - Date.now());
    // Redis is a wake-up hint only; PG is the source of truth.
    await this.redis.zadd('paylink:notifications:due', String(Date.now() + delayMs), String(row.id));
  }
}
