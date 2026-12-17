import { Module } from '@nestjs/common';
import { SUPPORT_PAYMENTS_REPOSITORY } from '../../common/contracts/tokens';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { SupportAccountsService } from './support-accounts.service';
import { SupportController } from './support.controller';
import { SupportPaymentsRepository } from './support-payments.repository';
import { SupportPaymentsService } from './support-payments.service';

@Module({
  imports: [AuditModule, AccountsModule],
  controllers: [SupportController],
  providers: [
    SupportPaymentsRepository,
    { provide: SUPPORT_PAYMENTS_REPOSITORY, useExisting: SupportPaymentsRepository },
    SupportPaymentsService,
    SupportAccountsService,
  ],
})
export class SupportModule {}

