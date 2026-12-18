import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { SupportReasonDto } from './dto/support.dto';
import { SupportAccountsService } from './support-accounts.service';
import { SupportPaymentsService } from './support-payments.service';

@ApiTags('Support')
@Controller('support')
@Roles(Role.SUPPORT)
export class SupportController {
  constructor(
    private readonly payments: SupportPaymentsService,
    private readonly accounts: SupportAccountsService,
  ) {}

  @Get('payments/:reference')
  @ApiPaylinkEndpoint({
    summary: 'Lookup payment by reference',
    description: 'Support-only. Returns payment details by reference for investigation. Does not expose raw secrets.',
    auth: { bearer: true, roles: ['SUPPORT'] },
    errors: [401, 403, 404],
  })
  @ApiParam({ name: 'reference', description: 'Payment reference code.' })
  @ApiOkResponse({ description: 'Payment details.', schema: { type: 'object', additionalProperties: true } })
  getPayment(@CurrentActor() actor: AuthenticatedActor, @Param('reference') reference: string) {
    return this.payments.getByReference(actor, reference);
  }

  @Post('accounts/:id/block')
  @ApiPaylinkEndpoint({
    summary: 'Block account',
    description: 'Support-only. Blocks an account with a reason (audited).',
    auth: { bearer: true, roles: ['SUPPORT'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiParam({ name: 'id', description: 'Account id.' })
  @ApiBody({ type: SupportReasonDto })
  @ApiOkResponse({ description: 'Blocked account/result.', schema: { type: 'object', additionalProperties: true } })
  block(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: SupportReasonDto) {
    return this.accounts.block(actor, id, dto.reason);
  }

  @Post('accounts/:id/unblock')
  @ApiPaylinkEndpoint({
    summary: 'Unblock account',
    description: 'Support-only. Unblocks an account with a reason (audited).',
    auth: { bearer: true, roles: ['SUPPORT'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiParam({ name: 'id', description: 'Account id.' })
  @ApiBody({ type: SupportReasonDto })
  @ApiOkResponse({ description: 'Unblocked account/result.', schema: { type: 'object', additionalProperties: true } })
  unblock(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: SupportReasonDto) {
    return this.accounts.unblock(actor, id, dto.reason);
  }
}
