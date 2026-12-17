import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { UpdateSystemConfigDto } from './dto/system-config.dto';
import { SystemConfigService } from './system-config.service';

@Controller('admin/config')
@Roles(Role.ADMIN)
export class SystemConfigController {
  constructor(private readonly config: SystemConfigService) {}

  @Get()
  list() {
    return this.config.list();
  }

  @Patch(':key')
  update(@CurrentActor() actor: AuthenticatedActor, @Param('key') key: string, @Body() dto: UpdateSystemConfigDto) {
    return this.config.update(actor, key, dto.value, dto.reason);
  }
}
