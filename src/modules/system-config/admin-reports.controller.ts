import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { DailyTotalsQueryDto } from './dto/system-config.dto';
import { ReportsService } from './reports.service';

@ApiTags('Admin Reports')
@Controller('admin/reports')
@Roles(Role.ADMIN)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('daily-totals')
  @ApiPaylinkEndpoint({
    summary: 'Get daily totals report',
    description:
      'Admin-only. Returns daily totals for the given Cairo business date (YYYY-MM-DD). Money totals are EGP exact decimals.',
    auth: { bearer: true, roles: ['ADMIN'] },
    errors: [400, 401, 403],
  })
  @ApiOkResponse({ description: 'Daily totals report.', schema: { type: 'object', additionalProperties: true } })
  getDailyTotals(@Query() query: DailyTotalsQueryDto) {
    return this.reports.dailyTotals(query.date);
  }
}
