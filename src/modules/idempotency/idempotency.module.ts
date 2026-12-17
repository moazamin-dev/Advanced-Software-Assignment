import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import {
  CLOCK_PORT,
  IDEMPOTENCY_PORT,
  IDEMPOTENCY_REPOSITORY,
} from '../../common/contracts/tokens';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';
import { IDEMPOTENCY_DEFAULT_TTL_HOURS } from './idempotency.constants';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { IdempotencyService } from './idempotency.service';
import { TypeOrmIdempotencyRepository } from './typeorm-idempotency.repository';

@Module({
  imports: [TypeOrmModule.forFeature([IdempotencyKeyEntity])],
  providers: [
    SystemClock,
    {
      provide: CLOCK_PORT,
      useExisting: SystemClock,
    },
    TypeOrmIdempotencyRepository,
    {
      provide: IDEMPOTENCY_REPOSITORY,
      useExisting: TypeOrmIdempotencyRepository,
    },
    {
      provide: IdempotencyService,
      inject: [IDEMPOTENCY_REPOSITORY, CLOCK_PORT, ConfigService],
      useFactory: (
        repo: TypeOrmIdempotencyRepository,
        clock: SystemClock,
        configService: ConfigService,
      ) => {
        const ttlHours =
          configService.get<number>('topups.idempotencyTtlHours') ??
          IDEMPOTENCY_DEFAULT_TTL_HOURS;
        return new IdempotencyService(repo, clock, ttlHours);
      },
    },
    {
      provide: IDEMPOTENCY_PORT,
      useExisting: IdempotencyService,
    },
    IdempotencyInterceptor,
  ],
  exports: [IdempotencyService, IDEMPOTENCY_PORT, IdempotencyInterceptor],
})
export class IdempotencyModule {}
