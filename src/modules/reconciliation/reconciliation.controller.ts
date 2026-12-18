import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { ImportSettlementDto } from './dto/import-settlement.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('settlements/:billerCode')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  @ApiPaylinkEndpoint({
    summary: 'Import biller settlement file',
    description:
      'Admin/Finance Analyst only. Imports a settlement file for a biller to reconcile UNKNOWN/FINAL payment outcomes. ' +
      'Idempotent by file hash: duplicate file import is a safe no-op (duplicate=true). Amount comparisons use exact EGP decimal semantics; business dates use Cairo business date.',
    auth: { bearer: true, roles: ['ADMIN', 'FINANCE_ANALYST'] },
    errors: [400, 401, 403, 404],
  })
  @ApiParam({ name: 'billerCode', example: 'TOPUPNET' })
  @ApiBody({ type: ImportSettlementDto })
  @ApiOkResponse({ description: 'Import result/summary.', schema: { type: 'object', properties: { status: { type: 'string' }, duplicate: { type: 'boolean' }, fileId: { type: 'string' }, summary: { type: 'object', additionalProperties: { type: 'number' } } }, required: ['status', 'duplicate', 'summary'] } })
  async importSettlement(@Param('billerCode') billerCode: string, @Body() body: ImportSettlementDto) {
    return this.reconciliation.importSettlementFile({
      billerCode,
      raw: body.raw,
      businessDate: body.businessDate,
    });
  }
}
