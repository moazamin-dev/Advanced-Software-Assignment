import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { PageResponse } from '../../common/pagination/pagination';
import { Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AuditService } from './audit.service';
import { AuditLogResponse, AuditSearchQueryDto } from './dto/audit.dto';

@ApiTags('Audit')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Roles(Role.AUDITOR, Role.ADMIN)
  @ApiPaylinkEndpoint({
    summary: 'Search audit logs',
    description:
      'Auditor/Admin-only. Searches audit logs by reference/actor/action/target/time window. Timestamps are ISO; business-sensitive operations in the system use Cairo business dates where applicable.',
    auth: { bearer: true, roles: ['AUDITOR', 'ADMIN'] },
    errors: [400, 401, 403],
  })
  @ApiOkResponse({ description: 'Paginated audit events.', schema: { type: 'object', properties: { data: { type: 'array', items: { type: 'object', additionalProperties: true } }, page: { type: 'number' }, limit: { type: 'number' }, hasNext: { type: 'boolean' } }, required: ['data','page','limit','hasNext'] } })
  async search(@Query() query: AuditSearchQueryDto): Promise<PageResponse<AuditLogResponse>> {
    return this.audit.search(query);
  }
}
