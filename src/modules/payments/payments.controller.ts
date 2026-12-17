import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Headers,
  NotFoundException,
  Post,
  Res,
} from '@nestjs/common';
import { HttpStatus } from '@nestjs/common';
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

  /** TODO(auth): actor/payer come from request body placeholders until auth lands. */
  @Post('payments')
  async pay(
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyHeader?: string,
    @Res({ passthrough: true }) res?: PaymentHttpResponse,
  ) {
    const idempotencyKey = idempotencyHeader ?? dto.idempotencyKey;
    if (!idempotencyKey) throw new BadRequestException('Idempotency-Key is required');

    try {
      const result = await this.paymentsService.pay(
        {
          quoteId: dto.quoteId,
          payerId: dto.payerId,
          customerId: dto.customerId,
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
