import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { UpdateSystemConfigDto } from './dto/system-config.dto';
import { SystemConfigService } from './system-config.service';

@ApiTags('Admin Config')
@Controller('admin/config')
@Roles(Role.ADMIN)
export class SystemConfigController {
  constructor(private readonly config: SystemConfigService) {}

  @Get()
  @ApiPaylinkEndpoint({
    summary: 'List system configuration',
    description: 'Admin-only. Lists runtime system configuration keys and values.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [401, 403],
  })
  @ApiOkResponse({ description: 'Config entries.', schema: { type: 'array', items: { type: 'object', additionalProperties: true } } })
  list() {
    return this.config.list();
  }

  @Patch(':key')
  @ApiPaylinkEndpoint({
    summary: 'Update system configuration key',
    description:
      'Admin-only. Updates a runtime-editable config key. Requires a reason (audited). Some keys may be non-editable and return 403/validation errors.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403, 404],
  })
  @ApiParam({ name: 'key', description: 'Configuration key.' })
  @ApiBody({ type: UpdateSystemConfigDto })
  @ApiOkResponse({ description: 'Updated config entry.', schema: { type: 'object', additionalProperties: true } })
  update(@CurrentActor() actor: AuthenticatedActor, @Param('key') key: string, @Body() dto: UpdateSystemConfigDto) {
    return this.config.update(actor, key, dto.value, dto.reason);
  }
}
