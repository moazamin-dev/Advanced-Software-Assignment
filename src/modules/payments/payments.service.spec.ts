import { Money } from '../../common/money/money';
import { PaymentRequestContextLoader } from './integration/payment-request-context.loader';
import { PayBillInput, PaymentOrchestrator } from './orchestration/payment-orchestration';
import { PaymentUnitOfWork } from './persistence/payment-unit-of-work';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  it('loads canonical context and runs orchestration inside the unit of work', async () => {
    const run = jest.fn(async (work: () => Promise<string>) => work());
    const unitOfWork = { run } as unknown as PaymentUnitOfWork;
    const orchestrator = {
      process: jest.fn().mockResolvedValue({ status: 'COMPLETED', paymentRef: 'p1' }),
    } as unknown as PaymentOrchestrator;
    const contextLoader = {
      load: jest.fn().mockResolvedValue({
        actorId: '9',
        customerId: '7',
        payerId: '9',
        payerRole: 'AGENT',
        payerWalletId: 'w9',
        fraud: {
          customer: { status: 'ACTIVE', blockedUntil: null, verificationLevel: 'VERIFIED' },
          initiatedRequestsInLast60Seconds: 0,
          dailyConsumedPrincipal: Money.parse('0.00'),
        },
      }),
    } as unknown as PaymentRequestContextLoader;
    const service = new PaymentsService(unitOfWork, orchestrator, contextLoader);
    const now = new Date('2026-12-15T10:00:00.000Z');

    await expect(service.pay({ quoteId: '11', payerId: '9' }, 'idem-1', now)).resolves.toMatchObject({
      status: 'COMPLETED',
    });
    expect(run).toHaveBeenCalledTimes(1);
    const input = (orchestrator.process as jest.Mock).mock.calls[0][0] as PayBillInput;
    expect(input).toMatchObject({
      actorId: '9',
      customerId: '7',
      payerId: '9',
      payerWalletId: 'w9',
      payerRole: 'AGENT',
      quoteId: '11',
      idempotencyKey: 'idem-1',
      requestPayload: { quoteId: '11', customerId: '7', payerId: '9' },
      now,
    });
  });
});
