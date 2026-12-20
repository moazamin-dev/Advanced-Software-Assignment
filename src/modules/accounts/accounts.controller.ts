import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AccountsService } from './accounts.service';
import { AccountResponse, AccountResponseDto, RequestVerificationDto, UpgradeVerificationDto, VerificationRequestResponse } from './dto/accounts.dto';

@ApiTags('Accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Post('me/verification-request')
  @Roles(Role.CUSTOMER)
  @ApiPaylinkEndpoint({
    summary: 'Request a Verified upgrade',
    description:
      'Customer-only. Creates (or returns) the pending Basic -> Verified request for the signed-in account. An admin approves or declines it.',
    auth: { bearer: true, roles: ['CUSTOMER'] },
    errors: [400, 401, 403],
  })
  @ApiBody({ type: RequestVerificationDto })
  @ApiOkResponse({ description: 'Verification request (pending, already verified or none).', schema: { type: 'object', additionalProperties: true } })
  requestVerification(
    @Body() dto: RequestVerificationDto,
    @CurrentActor() actor: AuthenticatedActor,
  ): Promise<VerificationRequestResponse> {
    return this.accounts.requestVerification(actor, dto.note);
  }

  @Get('me/verification-request')
  @Roles(Role.CUSTOMER)
  @ApiPaylinkEndpoint({
    summary: 'Get my verification request',
    description: 'Customer-only. Returns the latest Basic -> Verified request for the signed-in account.',
    auth: { bearer: true, roles: ['CUSTOMER'] },
    errors: [401, 403],
  })
  @ApiOkResponse({ description: 'Latest verification request or a NONE/ALREADY_VERIFIED status.', schema: { type: 'object', additionalProperties: true } })
  getMyVerificationRequest(@CurrentActor() actor: AuthenticatedActor): Promise<VerificationRequestResponse> {
    return this.accounts.getMyVerificationRequest(actor);
  }

  @Patch(':id/verification')
  @Roles(Role.ADMIN)
  @ApiPaylinkEndpoint({
    summary: 'Upgrade account verification level',
    description:
      'Admin-only action to upgrade an account to a higher verification level. Requires a reason for audit logging.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiParam({ name: 'id', description: 'Account id.' })
  @ApiBody({ type: UpgradeVerificationDto })
  @ApiOkResponse({ type: AccountResponseDto, description: 'Updated account.' })
  async upgrade(
    @Param('id') id: Id,
    @Body() dto: UpgradeVerificationDto,
    @CurrentActor() actor: AuthenticatedActor,
  ): Promise<AccountResponse> {
    const updated = await this.accounts.upgradeToVerified(actor, id, dto.reason);
    return AccountsService.toResponse(updated);
  }
}
