import { BadRequestException, ConflictException } from '@nestjs/common';
import { PaymentConflictError, PaymentProcessResult } from './orchestration/payment-orchestration';
import { httpStatusForPaymentResult, PaymentsController, PaymentHttpResponse } from './payments.controller';
import { PaymentsService } from './payments.service';

function makeResponse(): PaymentHttpResponse & { code?: number } {
  return {
    status(code: number) {
      this.code = code;
      return this;
    },
  };
}

describe('PaymentsController', () => {
  const dto = { quoteId: '1', idempotencyKey: 'fallback-key', payerId: '9', customerId: '7' };

  it('requires an idempotency key', async () => {
    const service = { pay: jest.fn() } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    await expect(controller.pay({ quoteId: '1' }, undefined, makeResponse())).rejects.toBeInstanceOf(BadRequestException);
    expect(service.pay).not.toHaveBeenCalled();
  });

  it('prefers the Idempotency-Key header and sets result status codes', async () => {
    const result: PaymentProcessResult = { status: 'UNKNOWN', paymentRef: 'p1' };
    const service = { pay: jest.fn().mockResolvedValue(result) } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    const res = makeResponse();

    await expect(controller.pay(dto, 'header-key', res)).resolves.toEqual(result);
    expect(service.pay).toHaveBeenCalledWith(
      { quoteId: '1', payerId: '9', customerId: '7' },
      'header-key',
    );
    expect(res.code).toBe(202);
    expect(httpStatusForPaymentResult('REJECTED')).toBe(422);
    expect(httpStatusForPaymentResult('COMPLETED')).toBe(200);
  });

  it('maps idempotency conflicts to 409', async () => {
    const service = {
      pay: jest.fn().mockRejectedValue(new PaymentConflictError('in flight')),
    } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    await expect(controller.pay(dto, 'k1', makeResponse())).rejects.toBeInstanceOf(ConflictException);
  });
});
