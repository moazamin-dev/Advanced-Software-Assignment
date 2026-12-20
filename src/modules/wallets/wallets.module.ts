import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import {
  CLOCK_PORT,
  LIMITS_CONFIG_PORT,
  RUNTIME_CONFIG_PORT,
  WALLETS_REPOSITORY,
} from '../../common/contracts/tokens';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PaymentsModule } from '../payments/payments.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { WalletEntity } from './entities/wallet.entity';
import { TopUpLimitService } from './topup-limit.service';
import { CardPanValidator, TopUpsService } from './topups.service';
import { TypeOrmWalletsRepository } from './typeorm-wallets.repository';
import { WalletsController } from './wallets.controller';
import { WalletsService } from './wallets.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([WalletEntity]),
    AccountsModule,
    LedgerModule,
    AuditModule,
    IdempotencyModule,
    PaymentsModule,
    SystemConfigModule,
  ],
  controllers: [WalletsController],
  providers: [
    SystemClock,
    {
      provide: CLOCK_PORT,
      useExisting: SystemClock,
    },
    TypeOrmWalletsRepository,
    {
      provide: WALLETS_REPOSITORY,
      useExisting: TypeOrmWalletsRepository,
    },
    {
      // Admin-editable limits from system_configurations (FR-24 / NFR-10).
      provide: LIMITS_CONFIG_PORT,
      useExisting: RUNTIME_CONFIG_PORT,
    },
    {
      provide: CardPanValidator,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        new CardPanValidator({
          testPans: configService.get<string[]>('topups.testPans') ?? [],
        }),
    },
    WalletsService,
    TopUpLimitService,
    TopUpsService,
  ],
  exports: [WalletsService, LIMITS_CONFIG_PORT],
})
export class WalletsModule {}
