import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LEDGER_REPOSITORY, WALLET_LEDGER_PORT } from '../../common/contracts/tokens';
import { AuditModule } from '../audit/audit.module';
import { LedgerEntryEntity } from './entities/ledger-entry.entity';
import { LedgerService } from './ledger.service';
import { TypeOrmLedgerRepository } from './typeorm-ledger.repository';

@Module({
  imports: [TypeOrmModule.forFeature([LedgerEntryEntity]), AuditModule],
  providers: [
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
