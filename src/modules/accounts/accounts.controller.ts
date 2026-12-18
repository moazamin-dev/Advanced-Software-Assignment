import { Body, Controller, Param, Patch } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AccountsService } from './accounts.service';
import { AccountResponse, AccountResponseDto, UpgradeVerificationDto } from './dto/accounts.dto';

@ApiTags('Accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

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
