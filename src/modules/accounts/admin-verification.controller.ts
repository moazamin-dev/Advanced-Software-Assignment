import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AccountsService } from './accounts.service';
import { DecideVerificationRequestDto, VerificationRequestResponse } from './dto/accounts.dto';

@ApiTags('Admin Verification')
@Controller('admin/verification-requests')
@Roles(Role.ADMIN)
export class AdminVerificationController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @ApiPaylinkEndpoint({
    summary: 'List verification requests',
    description: 'Admin-only. Lists Basic -> Verified requests, optionally filtered by status.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [401, 403],
  })
  @ApiOkResponse({ description: 'Verification requests.', schema: { type: 'array', items: { type: 'object', additionalProperties: true } } })
  list(@Query('status') status?: 'PENDING' | 'APPROVED' | 'DECLINED'): Promise<VerificationRequestResponse[]> {
    return this.accounts.listVerificationRequests(status);
  }

  @Post(':id/approve')
  @ApiPaylinkEndpoint({
    summary: 'Approve a verification request',
    description: 'Admin-only. Upgrades the account to Verified in the same transaction and audits the decision.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiParam({ name: 'id', description: 'Verification request id.' })
  @ApiBody({ type: DecideVerificationRequestDto })
  @ApiOkResponse({ description: 'Approved request.', schema: { type: 'object', additionalProperties: true } })
  approve(
    @Param('id') id: Id,
    @Body() dto: DecideVerificationRequestDto,
    @CurrentActor() actor: AuthenticatedActor,
  ): Promise<VerificationRequestResponse> {
    return this.accounts.decideVerificationRequest(actor, id, 'APPROVE', dto.reason);
  }

  @Post(':id/decline')
  @ApiPaylinkEndpoint({
    summary: 'Decline a verification request',
    description: 'Admin-only. Declines the request with an audited reason; the account stays Basic.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiParam({ name: 'id', description: 'Verification request id.' })
  @ApiBody({ type: DecideVerificationRequestDto })
  @ApiOkResponse({ description: 'Declined request.', schema: { type: 'object', additionalProperties: true } })
  decline(
    @Param('id') id: Id,
    @Body() dto: DecideVerificationRequestDto,
    @CurrentActor() actor: AuthenticatedActor,
  ): Promise<VerificationRequestResponse> {
    return this.accounts.decideVerificationRequest(actor, id, 'DECLINE', dto.reason);
  }
}
