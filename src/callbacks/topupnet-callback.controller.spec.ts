import {
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PaymentRecord } from '../payments/payment.contract';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { InMemoryPaymentRepository } from '../payments/testing/in-memory-payment.repository';
import {
  InvalidTopUpNetSignatureError,
  TopUpNetCallbackResult,
  UnknownTopUpNetCallbackReferenceError,
} from './topupnet-callback.contract';
import { TopUpNetCallbackController } from './topupnet-callback.controller';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { TopUpNetCallbackSignatureService } from './topupnet-callback-signature.service';
import { InMemoryBillerCallbackRepository } from './testing/in-memory-biller-callback.repository';

const request = {
  rawBody: '{"paylinkReference":"PL-2026-0000003","status":"SUCCESS"}',
  headers: { 'x-signature': 'abc' },
  body: { paylinkReference: 'PL-2026-0000003', status: 'SUCCESS' },
};

const processedResult: TopUpNetCallbackResult = {
  disposition: 'PROCESSED',
  paylinkReference: 'PL-2026-0000003',
  outcome: 'COMPLETED',
};

function controllerWith(
  handle: jest.Mock,
): TopUpNetCallbackController {
  return new TopUpNetCallbackController({
    handle,
  } as unknown as TopUpNetCallbackService);
}

describe('TopUpNetCallbackController', () => {
  it.each([
    ['missing', {}],
    ['invalid', { 'x-signature': 'not-hex' }],
  ])('returns 401 for a %s X-Signature', async (_label, headers) => {
    const handle = jest
      .fn()
      .mockRejectedValue(new InvalidTopUpNetSignatureError());
    const controller = controllerWith(handle);

    const error = await controller
      .handle({ ...request, headers })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(401);
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('returns 401 without business-state changes using the real service', async () => {
    const payment: PaymentRecord = {
      id: 'payment-1',
      paymentRef: 'PL-2026-0000003',
      billerCode: 'TOPUPNET',
      customerId: 'customer-1',
      state: 'UNKNOWN',
      principalAmount: '50.00',
      serviceFee: '1.00',
      totalAmount: '51.00',
      commissionAmount: '0.40',
      currency: 'EGP',
      createdAt: new Date('2026-12-16T10:20:30.000Z'),
    };
    const paymentRepository = new InMemoryPaymentRepository([payment]);
    const callbackRepository = new InMemoryBillerCallbackRepository();
    const publish = jest.fn();
    const service = new TopUpNetCallbackService(
      new TopUpNetCallbackSignatureService('callback-secret'),
      paymentRepository,
      new PaymentTransitionService({
        repository: paymentRepository,
        events: { publish },
      }),
      callbackRepository,
    );
    const controller = new TopUpNetCallbackController(service);

    const error = await controller
      .handle({ ...request, headers: {} })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((await paymentRepository.findById('payment-1'))?.state).toBe(
      'UNKNOWN',
    );
    expect(
      await paymentRepository.listTransitions('payment-1'),
    ).toHaveLength(0);
    expect(callbackRepository.all()).toHaveLength(0);
    expect(publish).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown paylinkReference', async () => {
    const handle = jest
      .fn()
      .mockRejectedValue(
        new UnknownTopUpNetCallbackReferenceError('PL-UNKNOWN'),
      );
    const controller = controllerWith(handle);

    const error = await controller
      .handle(request)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).getStatus()).toBe(404);
  });

  it.each([
    ['processed', processedResult],
    [
      'duplicate',
      {
        disposition: 'DUPLICATE',
        paylinkReference: 'PL-2026-0000003',
        outcome: 'COMPLETED',
      } satisfies TopUpNetCallbackResult,
    ],
    [
      'conflict',
      {
        disposition: 'CONFLICT',
        paylinkReference: 'PL-2026-0000003',
        outcome: 'FAILED',
      } satisfies TopUpNetCallbackResult,
    ],
  ])('returns 200 for a %s callback', async (_label, result) => {
    const handle = jest.fn().mockResolvedValue(result);
    const controller = controllerWith(handle);

    await expect(controller.handle(request)).resolves.toEqual(result);
  });
});
