import { Inject, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import Redis from 'ioredis';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { PaymentsModule } from '../payments/payments.module';
import { RequeryScheduleEntity } from '../payments/entities/requery-schedule.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { BillerEntity } from '../billing/entities/biller.entity';
import { RequeryWorkerService } from './requery.worker';
import { REDIS_CLIENT } from './redis.tokens';
import { RedisModule } from './redis.module';
import { EventBus } from './event-bus';

@Module({
  imports: [
    RedisModule,
    NotificationsModule,
    ReconciliationModule,
    PaymentsModule,
    TypeOrmModule.forFeature([RequeryScheduleEntity, PaymentEntity, BillerEntity]),
  ],
  providers: [RequeryWorkerService],
  exports: [RequeryWorkerService],
})
export class WorkerModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerModule.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly notifications: NotificationsService,
    private readonly requery: RequeryWorkerService,
    private readonly dataSource: DataSource,
    private readonly events: EventBus,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.WORKER_ENABLED !== 'true') return;
    try { await this.redis.connect(); } catch { /* lazy/offline-safe */ }
    await this.rebuildQueues();
    this.timer = setInterval(() => {
      void this.tick().catch((err) => this.logger.error(`Worker tick failed: ${String(err)}`));
    }, 5000);
    this.logger.log('Background workers started (notifications + requery + velocity expiry)');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
  }

  private async rebuildQueues(): Promise<void> {
    const due = await this.dataSource.query(`SELECT id::text AS id, scheduled_at FROM requery_schedules WHERE status = 'PENDING' ORDER BY scheduled_at ASC`);
    for (const row of due) {
      const score = new Date(row.scheduled_at).getTime();
      await this.redis.zadd('paylink:requery:due', String(score), String(row.id)).catch(() => undefined);
    }
    await this.notifications.rebuildQueueFromDb().catch(() => undefined);
    this.logger.log(`Rebuilt Redis hints from PG: requery=${due.length}`);
  }

  private async tick(): Promise<void> {
    await this.releaseExpiredVelocityBlocks();
    const requery = await this.requery.processDue(50);
    const notificationsCount = await this.notifications.processDue(50);
    if (requery > 0 || notificationsCount > 0) {
      await this.events.publish({ type: 'payment.requery.due', scheduleId: 'batch' }).catch(() => undefined);
    }
  }

  private async releaseExpiredVelocityBlocks(): Promise<void> {
    await this.dataSource.query(
      `UPDATE accounts SET status = 'ACTIVE', blocked_until = NULL, block_reason = NULL
        WHERE status = 'VELOCITY_BLOCKED' AND blocked_until IS NOT NULL AND blocked_until <= NOW()`,
    );
  }
}
