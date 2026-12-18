import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { BillingController } from './billing.controller';
import { AmountOutOfRangeError, BillerNotAvailableError, BillingService } from './billing.service';
import { CreateQuoteDto } from './dto/create-quote.dto';

describe('BillingController', () => {
  const service = {
    listBillers: jest.fn(),
    inquire: jest.fn(),
  } as unknown as jest.Mocked<BillingService>;

  const actor = { accountId: '99', role: Role.CUSTOMER, tokenId: 't1', tokenVersion: 1 };
  const controller = new BillingController(service);

  beforeEach(() => jest.clearAllMocks());

  it('lists billers', async () => {
    service.listBillers.mockResolvedValue([{ code: 'ELECTROCO' } as any]);
    await expect(controller.listBillers()).resolves.toEqual({ billers: [{ code: 'ELECTROCO' }] });
  });

  it('creates a quote', async () => {
    const dto: CreateQuoteDto = {
      billerCode: 'NETCO',
      serviceCode: 'DSL',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '100.00',
    };
    service.inquire.mockResolvedValue({
      quote: { quoteId: 'q1', billerCode: 'NETCO', totalAmount: '104.99' },
      biller: { code: 'NETCO', name: 'NetCo' },
      serviceCode: 'DSL',
    } as any);

    const result = await controller.createQuote(dto, actor);
    expect(service.inquire).toHaveBeenCalledWith(
      expect.objectContaining({
        billerCode: 'NETCO',
        serviceCode: 'DSL',
        subscriberIdentifier: 'cust2000',
        requestedAmount: '100.00',
      }),
    );
    expect(result.quote.quoteId).toBe('q1');
  });

  it('maps domain errors to HTTP errors', async () => {
    const dto: CreateQuoteDto = { billerCode: 'NETCO', subscriberIdentifier: 'cust2000', requestedAmount: '4.99' };
    service.inquire.mockRejectedValueOnce(new AmountOutOfRangeError());
    await expect(controller.createQuote(dto, actor)).rejects.toBeInstanceOf(BadRequestException);
    service.inquire.mockRejectedValueOnce(new BillerNotAvailableError('NETCO'));
    await expect(controller.createQuote(dto, actor)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
