import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { ImportSettlementDto } from './dto/import-settlement.dto';
import { ImportNetCoResultsDto, UploadNetCoBatchDto } from './dto/netco-batch.dto';
import { NetCoBatchService } from './netco-batch.service';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(
    private readonly reconciliation: ReconciliationService,
    private readonly netco: NetCoBatchService,
  ) {}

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

  @Post('netco/batch')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  @ApiPaylinkEndpoint({
    summary: 'Upload the daily NetCo batch',
    description:
      'Admin/Finance Analyst only. Moves FundsHeld NetCo payments for the Cairo business date to SentToBiller and returns the generated CSV batch file. No live biller call or timeout applies.',
    auth: { bearer: true, roles: ['ADMIN', 'FINANCE_ANALYST'] },
    errors: [400, 401, 403, 404],
  })
  @ApiBody({ type: UploadNetCoBatchDto })
  @ApiOkResponse({ description: 'Generated batch file and number of payments uploaded.', schema: { type: 'object', additionalProperties: true } })
  async uploadNetCoBatch(@Body() body: UploadNetCoBatchDto) {
    return this.netco.uploadBatch('NETCO', body.businessDate);
  }

  @Post('batches/:billerCode')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  @ApiPaylinkEndpoint({
    summary: 'Upload a daily batch for a biller',
    description:
      'Admin/Finance Analyst only. Moves FundsHeld payments of the selected biller for the Cairo business date to SentToBiller and returns the generated CSV batch file. Batch billers have no live call or timeout.',
    auth: { bearer: true, roles: ['ADMIN', 'FINANCE_ANALYST'] },
    errors: [400, 401, 403, 404],
  })
  @ApiParam({ name: 'billerCode', example: 'NETCO' })
  @ApiBody({ type: UploadNetCoBatchDto })
  @ApiOkResponse({ description: 'Generated batch file and number of payments uploaded.', schema: { type: 'object', additionalProperties: true } })
  async uploadBatch(@Param('billerCode') billerCode: string, @Body() body: UploadNetCoBatchDto) {
    return this.netco.uploadBatch(billerCode, body.businessDate);
  }

  @Post('netco/results')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  @ApiPaylinkEndpoint({
    summary: 'Import the NetCo result file',
    description:
      'Admin/Finance Analyst only. Resolves SentToBiller NetCo payments from the next-morning result CSV: PAID -> Completed (+ capture/commission), REFUSED -> Failed -> Refunded (+ release). Missing, duplicate, malformed or unknown lines are flagged and never refunded automatically.',
    auth: { bearer: true, roles: ['ADMIN', 'FINANCE_ANALYST'] },
    errors: [400, 401, 403, 404],
  })
  @ApiBody({ type: ImportNetCoResultsDto })
  @ApiOkResponse({ description: 'Result-file processing summary.', schema: { type: 'object', additionalProperties: true } })
  async importNetCoResults(@Body() body: ImportNetCoResultsDto) {
    return this.netco.importResults('NETCO', body.raw, body.businessDate);
  }

  @Post('batches/:billerCode/results')
  @Roles(Role.ADMIN, Role.FINANCE_ANALYST)
  @ApiPaylinkEndpoint({
    summary: 'Import a biller batch result file',
    description:
      'Admin/Finance Analyst only. Resolves SentToBiller payments of the selected biller from its result CSV. NetCo: PAID -> Completed (+ capture/commission), REFUSED -> Failed -> Refunded (+ release). Missing, duplicate, malformed or unknown lines are flagged and never refunded automatically.',
    auth: { bearer: true, roles: ['ADMIN', 'FINANCE_ANALYST'] },
    errors: [400, 401, 403, 404],
  })
  @ApiParam({ name: 'billerCode', example: 'NETCO' })
  @ApiBody({ type: ImportNetCoResultsDto })
  @ApiOkResponse({ description: 'Result-file processing summary.', schema: { type: 'object', additionalProperties: true } })
  async importBatchResults(@Param('billerCode') billerCode: string, @Body() body: ImportNetCoResultsDto) {
    return this.netco.importResults(billerCode, body.raw, body.businessDate);
  }
}
