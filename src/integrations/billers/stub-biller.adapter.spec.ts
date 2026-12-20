import { Money } from '../../common/money/money';
import {
  BillerOperationNotSupportedError,
  StubBillerAdapter,
  createElectroCoStubAdapter,
  createGenericStubAdapter,
  createNetCoStubAdapter,
} from './stub-biller.adapter';

describe('biller payment/status stubs', () => {
  it('pays a live biller through the adapter contract', async () => {
    const adapter = createElectroCoStubAdapter();
    const result = await adapter.pay({
      paymentRef: 'pay-1',
      billerCode: 'ELECTROCO',
      subscriberIdentifier: '12345678',
      principal: Money.parse('100.00'),
    });

    expect(result.outcome).toBe('SUCCESS');
    expect(result.billerReference).toContain('pay-1');
  });

  it('queries status without creating a second payment', async () => {
    const adapter = createElectroCoStubAdapter();
    const result = await adapter.queryStatus({
      paymentRef: 'pay-1',
      billerCode: 'ELECTROCO',
      subscriberIdentifier: '12345678',
      billerReference: 'ECO-12345678',
    });

    expect(result.outcome).toBe('SUCCESS');
    expect(result.billerReference).toBe('ECO-12345678');
  });

  it('rejects live pay/status calls for batch-only NetCo', async () => {
    const adapter = createNetCoStubAdapter();
    await expect(
      adapter.pay({
        paymentRef: 'pay-2',
        billerCode: 'NETCO',
        subscriberIdentifier: 'CUST-001',
        principal: Money.parse('200.00'),
      }),
    ).rejects.toBeInstanceOf(BillerOperationNotSupportedError);
    await expect(
      adapter.queryStatus({
        paymentRef: 'pay-2',
        billerCode: 'NETCO',
        subscriberIdentifier: 'CUST-001',
      }),
    ).rejects.toBeInstanceOf(BillerOperationNotSupportedError);
  });

  it('quotes a catalog-added biller through the generic demo adapter', async () => {
    const adapter = createGenericStubAdapter('GASCO');

    const explicit = await adapter.inquire({
      billerCode: 'GASCO',
      subscriberIdentifier: '01000000000',
      requestedAmount: '123.45',
    });
    const fallback = await adapter.inquire({
      billerCode: 'GASCO',
      subscriberIdentifier: '01000000000',
    });

    expect(explicit.billAmount.toString()).toBe('123.45');
    expect(fallback.billAmount.toString()).toBe('200.00');
    expect(explicit.billerReference).toBe('GASCO-01000000000');
  });

  it('allows custom pay handlers for refusal tests', async () => {
    const adapter = new StubBillerAdapter(
      'AQUACO',
      () => ({ subscriberIdentifier: '123456', billAmount: Money.parse('340.00'), currency: 'EGP' }),
      () => ({ outcome: 'REFUSED', failureReason: 'amount mismatch' }),
    );
    const result = await adapter.pay({
      paymentRef: 'pay-3',
      billerCode: 'AQUACO',
      subscriberIdentifier: '123456',
      principal: Money.parse('340.00'),
    });
    expect(result).toMatchObject({ outcome: 'REFUSED', failureReason: 'amount mismatch' });
  });
});
