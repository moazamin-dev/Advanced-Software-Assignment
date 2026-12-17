import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { PageResponse } from '../../common/pagination/pagination';
import { Roles } from '../../common/security/security';
import { AuditService } from './audit.service';
import { AuditLogResponse, AuditSearchQueryDto } from './dto/audit.dto';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Roles(Role.AUDITOR, Role.ADMIN)
  async search(@Query() query: AuditSearchQueryDto): Promise<PageResponse<AuditLogResponse>> {
    return this.audit.search(query);
  }
}
