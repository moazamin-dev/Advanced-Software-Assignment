import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.tokens';

export type PaylinkEvent =
  | { type: 'notification.due'; notificationId: string }
  | { type: 'payment.requery.due'; scheduleId: string }
  | { type: 'reconciliation.imported'; fileId: string; billerCode: string };

const STREAM = 'paylink:events';

/** Lightweight Redis Streams event bus. Redis is transport only; PG remains source of truth. */
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  constructor(@Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis) {}

  async publish(event: PaylinkEvent): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.xadd(STREAM, '*', 'type', event.type, 'payload', JSON.stringify(event));
    } catch (err) {
      this.logger.warn(`Event publish failed (${event.type}): ${String(err)}`);
    }
  }

  async read(count = 50): Promise<PaylinkEvent[]> {
    if (!this.redis) return [];
    try {
      const rows = (await this.redis.xrevrange(STREAM, '+', '-', 'COUNT', count)) as Array<[string, string[]]>;
      return rows
        .map(([, fields]) => {
          const idx = fields.indexOf('payload');
          if (idx < 0) return null;
          try { return JSON.parse(fields[idx + 1]) as PaylinkEvent; } catch { return null; }
        })
        .filter((v): v is PaylinkEvent => v !== null)
        .reverse();
    } catch {
      return [];
    }
  }
}