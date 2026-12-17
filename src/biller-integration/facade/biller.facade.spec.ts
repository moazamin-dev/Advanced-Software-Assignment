import { HangingBillerAdapter } from '../testing/fakes/hanging-biller.adapter';
import { ScriptedBillerAdapter } from '../testing/fakes/scripted-biller.adapter';
import {
  BillInquiryRequest,
  BillerAdapterNotFoundError,
  BillerPaymentRequest,
  BillerTimeoutError,
} from '../contracts';
import { BillerAdapterRegistry } from '../registry/biller-adapter.registry';
import { BillerFacade } from './biller.facade';

const inquiryRequest: BillInquiryRequest = {
  billerCode: 'ELECTROCO',
  serviceCode: 'ELECTRICITY',
  subscriberIdentifier: 'SUB-123',
  inputFields: { meterNumber: 'M-1' },
};

const paymentRequest: BillerPaymentRequest = {
  paymentRef: 'PAY-1',
  billerCode: 'ELECTROCO',
  quoteId: 'QUOTE-1',
  subscriberIdentifier: 'SUB-123',
  amount: '100.00',
  currency: 'EGP',
};

describe('BillerFacade', () => {
  it('delegates an inquiry to the adapter resolved for the biller', async () => {
    const adapter = new ScriptedBillerAdapter('ELECTROCO');
    const facade = new BillerFacade(new BillerAdapterRegistry([adapter]), {
      requestTimeoutMs: 100,
    });

    const quote = await facade.inquire(inquiryRequest);

    expect(quote.billerCode).toBe('ELECTROCO');
    expect(adapter.inquiryRequests).toEqual([inquiryRequest]);
  });

  it('delegates a payment and returns the biller result', async () => {
    const adapter = new ScriptedBillerAdapter('ELECTROCO', {
      payment: { outcome: 'COMPLETED', billerReference: 'BILLER-REF-1' },
    });
    const facade = new BillerFacade(new BillerAdapterRegistry([adapter]), {
      requestTimeoutMs: 100,
    });

    const result = await facade.pay(paymentRequest);

    expect(result).toEqual({
      outcome: 'COMPLETED',
      billerReference: 'BILLER-REF-1',
    });
    expect(adapter.paymentRequests).toEqual([paymentRequest]);
  });

  it('delegates a status query to the adapter resolved for the biller', async () => {
    const adapter = new ScriptedBillerAdapter('ELECTROCO', {
      status: { outcome: 'COMPLETED', billerReference: 'BILLER-REF-1' },
    });
    const facade = new BillerFacade(new BillerAdapterRegistry([adapter]), {
      requestTimeoutMs: 100,
    });

    const result = await facade.queryStatus('ELECTROCO', 'BILLER-REF-1');

    expect(result.outcome).toBe('COMPLETED');
    expect(adapter.statusQueries).toEqual(['BILLER-REF-1']);
  });

  it('returns UNKNOWN instead of failing when a payment times out', async () => {
    const hanging = new HangingBillerAdapter('AQUACO');
    const facade = new BillerFacade(new BillerAdapterRegistry([hanging]), {
      requestTimeoutMs: 20,
    });

    const result = await facade.pay({
      ...paymentRequest,
      billerCode: 'AQUACO',
    });

    expect(result.outcome).toBe('UNKNOWN');
    expect(hanging.calls).toEqual(['pay']);
  });

  it('rejects an inquiry that times out', async () => {
    const facade = new BillerFacade(
      new BillerAdapterRegistry([new HangingBillerAdapter('AQUACO')]),
      { requestTimeoutMs: 20 },
    );

    await expect(
      facade.inquire({ ...inquiryRequest, billerCode: 'AQUACO' }),
    ).rejects.toBeInstanceOf(BillerTimeoutError);
  });

  it('returns UNKNOWN when a status query times out', async () => {
    const facade = new BillerFacade(
      new BillerAdapterRegistry([new HangingBillerAdapter('AQUACO')]),
      { requestTimeoutMs: 20 },
    );

    const result = await facade.queryStatus('AQUACO', 'BILLER-REF-1');

    expect(result.outcome).toBe('UNKNOWN');
    expect(result.billerReference).toBe('BILLER-REF-1');
  });

  it('rejects when the biller has no registered adapter', async () => {
    const facade = new BillerFacade(new BillerAdapterRegistry(), {
      requestTimeoutMs: 100,
    });

    await expect(
      facade.pay({ ...paymentRequest, billerCode: 'NETCO' }),
    ).rejects.toBeInstanceOf(BillerAdapterNotFoundError);
  });
});
