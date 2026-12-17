import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ACCOUNT_QUERY_PORT,
  ACCOUNT_STATUS_PORT,
  ACCOUNTS_REPOSITORY,
} from '../../common/contracts/tokens';
import { AuditModule } from '../audit/audit.module';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { AccountEntity } from './entities/account.entity';
import { TypeOrmAccountsRepository } from './typeorm-accounts.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AccountEntity]), AuditModule],
  controllers: [AccountsController],
  providers: [
    TypeOrmAccountsRepository,
    {
      provide: ACCOUNTS_REPOSITORY,
      useExisting: TypeOrmAccountsRepository,
    },
    AccountsService,
    {
      provide: ACCOUNT_QUERY_PORT,
      useExisting: AccountsService,
    },
    {
      provide: ACCOUNT_STATUS_PORT,
      useExisting: AccountsService,
    },
  ],
  exports: [AccountsService, ACCOUNT_QUERY_PORT, ACCOUNT_STATUS_PORT],
})
export class AccountsModule {}
