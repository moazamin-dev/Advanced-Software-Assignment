import { Body, Controller, Param, Post } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { Roles } from '../../common/security/security';
import { ReconciliationService } from './reconciliation.service';

class ImportSettlementDto {
  raw!: string;
  businessDate?: string;
}

@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('settlements/:billerCode')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  async importSettlement(@Param('billerCode') billerCode: string, @Body() body: ImportSettlementDto) {
    return this.reconciliation.importSettlementFile({
      billerCode,
      raw: body.raw,
      businessDate: body.businessDate,
    });
  }
}
