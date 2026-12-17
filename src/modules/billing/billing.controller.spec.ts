import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { AmountOutOfRangeError, BillerNotAvailableError, BillingService } from './billing.service';
import { CreateQuoteDto } from './dto/create-quote.dto';

describe('BillingController (FR-7/FR-8 endpoints)', () => {
  const service = {
    listBillers: jest.fn(),
    inquire: jest.fn(),
  } as unknown as jest.Mocked<BillingService>;
  const controller = new BillingController(service);

  beforeEach(() => jest.clearAllMocks());

  it('GET /billers returns active biller definitions', async () => {
    service.listBillers.mockResolvedValue([]);
    expect(await controller.listBillers()).toEqual({ billers: [] });
  });

  it('POST /quotes maps DTO to inquiry and returns the quote', async () => {
    const dto: CreateQuoteDto = {
      billerCode: 'NETCO',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      customerId: '99',
    };
    service.inquire.mockResolvedValue({
      quote: {
        quoteId: '42',
        billerCode: 'NETCO',
        subscriberIdentifier: 'cust2000',
        billAmount: '200.00',
        quotedFee: '2.00',
        totalAmount: '202.00',
        currency: 'EGP',
        expiresAt: new Date(),
        createdAt: new Date(),
      },
      biller: { code: 'NETCO', name: 'NetCo' },
    });
    const result = await controller.createQuote(dto);
    expect(service.inquire).toHaveBeenCalledWith(expect.objectContaining({
      billerCode: 'NETCO',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      customerId: '99',
    }));
    expect((result as { quote: { totalAmount: string } }).quote.totalAmount).toBe('202.00');
  });

  it('maps out-of-range amount to 400 and disabled biller to 503', async () => {
    const dto: CreateQuoteDto = { billerCode: 'NETCO', subscriberIdentifier: 'cust2000', requestedAmount: '4.99' };
    service.inquire.mockRejectedValueOnce(new AmountOutOfRangeError());
    await expect(controller.createQuote(dto)).rejects.toBeInstanceOf(BadRequestException);
    service.inquire.mockRejectedValueOnce(new BillerNotAvailableError('NETCO'));
    await expect(controller.createQuote(dto)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
