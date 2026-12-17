import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import { CLOCK_PORT, LEDGER_REPOSITORY, WALLET_LEDGER_PORT } from '../../common/contracts/tokens';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { LedgerEntryEntity } from './entities/ledger-entry.entity';
import { LedgerService } from './ledger.service';
import { TypeOrmLedgerRepository } from './typeorm-ledger.repository';

@Module({
  imports: [TypeOrmModule.forFeature([LedgerEntryEntity]), AccountsModule, AuditModule],
  providers: [
    SystemClock,
    { provide: CLOCK_PORT, useExisting: SystemClock },
    TypeOrmLedgerRepository,
    {
      provide: LEDGER_REPOSITORY,
      useExisting: TypeOrmLedgerRepository,
    },
    LedgerService,
    {
      provide: WALLET_LEDGER_PORT,
      useExisting: LedgerService,
    },
  ],
  exports: [LedgerService, WALLET_LEDGER_PORT],
})
export class LedgerModule {}
