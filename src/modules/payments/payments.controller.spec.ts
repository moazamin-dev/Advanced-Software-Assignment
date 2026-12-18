import { BadRequestException, ConflictException } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { PaymentsController, PaymentHttpResponse, httpStatusForPaymentResult } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaymentConflictError, PaymentProcessResult } from './orchestration/payment-orchestration';

function makeResponse(): PaymentHttpResponse & { code?: number } {
  return {
    code: undefined,
    status(code: number) {
      this.code = code;
      return this;
    },
  };
}

describe('PaymentsController', () => {
  const dto = { quoteId: '1', idempotencyKey: 'fallback-key', customerId: '7' };
  const actor = { accountId: '9', role: Role.CUSTOMER, tokenId: 't1', tokenVersion: 1 };

  it('requires an idempotency key', async () => {
    const service = { pay: jest.fn() } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    await expect(controller.pay({ quoteId: '1' }, undefined, makeResponse(), actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.pay).not.toHaveBeenCalled();
  });

  it('prefers the Idempotency-Key header and sets result status codes', async () => {
    const result: PaymentProcessResult = { status: 'UNKNOWN', paymentRef: 'p1' };
    const service = { pay: jest.fn().mockResolvedValue(result) } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    const res = makeResponse();

    await expect(controller.pay(dto, 'header-key', res, actor)).resolves.toEqual(result);
    expect(service.pay).toHaveBeenCalledWith(
      { quoteId: '1', payerId: '9', customerId: undefined },
      'header-key',
    );
    expect(res.code).toBe(202);
    expect(httpStatusForPaymentResult('REJECTED')).toBe(422);
    expect(httpStatusForPaymentResult('COMPLETED')).toBe(200);
  });

  it('derives the payer from the authenticated actor, not the request body', async () => {
    const result: PaymentProcessResult = { status: 'COMPLETED', paymentRef: 'p2' };
    const service = { pay: jest.fn().mockResolvedValue(result) } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    const agent = { accountId: '55', role: Role.AGENT, tokenId: 't2', tokenVersion: 1 };

    // Legacy clients may still send payerId; it is not part of the DTO and is ignored.
    await controller.pay({ ...dto, payerId: '999' } as any, 'k-agent', makeResponse(), agent);
    expect(service.pay).toHaveBeenCalledWith(
      { quoteId: '1', payerId: '55', customerId: '7' },
      'k-agent',
    );
  });

  it('maps idempotency conflicts to 409', async () => {
    const service = {
      pay: jest.fn().mockRejectedValue(new PaymentConflictError('in flight')),
    } as unknown as PaymentsService;
    const controller = new PaymentsController(service);
    await expect(controller.pay(dto, 'k1', makeResponse(), actor)).rejects.toBeInstanceOf(ConflictException);
  });
});
