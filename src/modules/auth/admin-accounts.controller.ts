import { Body, Controller, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AccountResponseDto } from '../accounts/dto/accounts.dto';
import { AuthService } from './auth.service';
import { CreateStaffAccountDto } from './dto/auth.dto';

@ApiTags('Admin Accounts')
@Controller('admin/accounts')
@Roles(Role.ADMIN)
export class AdminAccountsController {
  constructor(private readonly auth: AuthService) {}

  @Post()
  @ApiPaylinkEndpoint({
    summary: 'Create an agent/staff account',
    description:
      'Admin-only. Creates an operational account with login credentials and a wallet. Role defaults to AGENT; SUPPORT, FINANCE_ANALYST and AUDITOR are also allowed.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403, 409],
  })
  @ApiBody({ type: CreateStaffAccountDto })
  @ApiOkResponse({ type: AccountResponseDto, description: 'Created account.' })
  async create(
    @CurrentActor() actor: AuthenticatedActor,
    @Body() dto: CreateStaffAccountDto,
  ): Promise<AccountResponseDto> {
    const account = await this.auth.createStaffAccount(actor, dto);
    return {
      id: account.id,
      mobile: account.mobile,
      fullName: account.fullName,
      role: account.role,
      verificationLevel: account.verificationLevel,
      status: account.status,
      createdAt: account.createdAt,
    };
  }
}
