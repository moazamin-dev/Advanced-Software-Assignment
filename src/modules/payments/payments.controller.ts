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
import { Role } from '../../common/contracts/enums';
import { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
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

@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('payments')
  @Roles(Role.CUSTOMER, Role.AGENT)
  async pay(
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyHeader?: string,
    @Res({ passthrough: true }) res?: PaymentHttpResponse,
    @CurrentActor() actor?: AuthenticatedActor,
  ) {
    if (!actor) throw new UnauthorizedException('Authenticated actor is required');
    const idempotencyKey = idempotencyHeader ?? dto.idempotencyKey;
    if (!idempotencyKey) throw new BadRequestException('Idempotency-Key is required');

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
