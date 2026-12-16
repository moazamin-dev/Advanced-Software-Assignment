import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { Roles } from '../../common/security/security';
import { DailyTotalsQueryDto } from './dto/system-config.dto';
import { ReportsService } from './reports.service';

@Controller('admin/reports')
@Roles(Role.ADMIN)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('daily-totals')
  getDailyTotals(@Query() query: DailyTotalsQueryDto) {
    return this.reports.dailyTotals(query.date);
  }
}
