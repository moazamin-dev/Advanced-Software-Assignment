import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Headers,
  NotFoundException,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpStatus } from '@nestjs/common';
import { ApiBody, ApiHeader, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentAccountNotFoundError } from './integration/payment-request-context.loader';
import {
  PaymentConflictError,
  PaymentProcessStatus,
  PaymentQuoteExpiredError,
  PaymentReConfirmationRequiredError,
  SameBillInProgressError,
} from './orchestration/payment-orchestration';
import { PaymentsService } from './payments.service';

/** Minimal structural type so no Express type dependency is required. */
export interface PaymentHttpResponse {
  status(code: number): unknown;
}

export function httpStatusForPaymentResult(status: PaymentProcessStatus): number {
  if (status === 'REJECTED') return HttpStatus.UNPROCESSABLE_ENTITY;
  if (status === 'UNKNOWN' || status === 'FUNDS_HELD') return HttpStatus.ACCEPTED;
  return HttpStatus.OK;
}

@ApiTags('Payments')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('payments')
  @Roles(Role.CUSTOMER, Role.AGENT)
  @ApiPaylinkEndpoint({
    summary: 'Pay a quote',
    description:
      'Executes a payment for a previously created quote. Requires the Idempotency-Key header (generate a new value per payment; reuse only when retrying the same request). Payer is the authenticated actor. ' +
      'Status semantics: 200 for final success states, 202 for UNKNOWN/FUNDS_HELD (async resolution via TopUpNet callback/reconciliation), 422 for REJECTED. ' +
      'Amounts are EGP exact decimals; business date is Cairo-based. Duplicate in-progress/quote conflicts return 409.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT'] },
    errors: [400, 401, 403, 404, 409, 422],
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Unique key for safe payment retries (new value per payment; reuse only when retrying the same request).' })
  @ApiBody({ type: CreatePaymentDto })
  @ApiResponse({ status: 200, description: 'Payment completed/failed-final as returned by orchestrator (see response status field).' })
  @ApiResponse({ status: 202, description: 'Payment is UNKNOWN or FUNDS_HELD and may be resolved asynchronously by callback/reconciliation.' })
  @ApiResponse({ status: 422, description: 'Payment rejected (e.g. biller refused).' })
  async pay(
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res?: PaymentHttpResponse,
    @CurrentActor() actor?: AuthenticatedActor,
  ) {
    if (!actor) throw new UnauthorizedException('Authenticated actor is required');
    if (!idempotencyKey?.trim()) throw new BadRequestException('Idempotency-Key header is required');

    try {
      const result = await this.paymentsService.pay(
        {
          quoteId: dto.quoteId,
          // Payer is always the authenticated account. Customers cannot pay
          // from another account; agents pay from their own agent wallet.
          payerId: actor.accountId,
          // Customer is authoritative from the quote; agents only use this to
          // disambiguate legacy in-memory quotes.
          customerId: actor.role === Role.AGENT ? dto.customerId : undefined,
        },
        idempotencyKey,
      );
      res?.status(httpStatusForPaymentResult(result.status));
      return result;
    } catch (err) {
      if (err instanceof PaymentConflictError || err instanceof PaymentQuoteExpiredError ||
          err instanceof PaymentReConfirmationRequiredError || err instanceof SameBillInProgressError) {
        throw new ConflictException(err.message);
      }
      if (err instanceof PaymentAccountNotFoundError) throw new NotFoundException(err.message);
      throw err;
    }
  }
}
