import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { SupportReasonDto } from './dto/support.dto';
import { SupportAccountsService } from './support-accounts.service';
import { SupportPaymentsService } from './support-payments.service';

@Controller('support')
@Roles(Role.SUPPORT)
export class SupportController {
  constructor(
    private readonly payments: SupportPaymentsService,
    private readonly accounts: SupportAccountsService,
  ) {}

  @Get('payments/:reference')
  getPayment(@CurrentActor() actor: AuthenticatedActor, @Param('reference') reference: string) {
    return this.payments.getByReference(actor, reference);
  }

  @Post('accounts/:id/block')
  block(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: SupportReasonDto) {
    return this.accounts.block(actor, id, dto.reason);
  }

  @Post('accounts/:id/unblock')
  unblock(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: SupportReasonDto) {
    return this.accounts.unblock(actor, id, dto.reason);
  }
}
