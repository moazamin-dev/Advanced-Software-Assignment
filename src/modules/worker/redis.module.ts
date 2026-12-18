import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.tokens';
import { EventBus } from './event-bus';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const host = config.get<string>('redis.host') ?? process.env.REDIS_HOST ?? '127.0.0.1';
        const port = Number(config.get<number>('redis.port') ?? process.env.REDIS_PORT ?? 6379);
        const client = new Redis({ host, port, lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
        client.on('error', () => undefined); // worker will log operational errors
        return client;
      },
    },
    EventBus,
  ],
  exports: [REDIS_CLIENT, EventBus],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      try {
        this.redis.disconnect();
      } catch {
        // ignore shutdown cleanup errors
      }
    }
  }
}