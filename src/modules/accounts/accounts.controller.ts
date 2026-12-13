import { Body, Controller, Param, Patch } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { AccountsService } from './accounts.service';
import { AccountResponse, UpgradeVerificationDto } from './dto/accounts.dto';

@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Patch(':id/verification')
  @Roles(Role.ADMIN)
  async upgrade(
    @Param('id') id: Id,
    @Body() dto: UpgradeVerificationDto,
    @CurrentActor() actor: AuthenticatedActor,
  ): Promise<AccountResponse> {
    const updated = await this.accounts.upgradeToVerified(actor, id, dto.reason);
    return AccountsService.toResponse(updated);
  }
}
