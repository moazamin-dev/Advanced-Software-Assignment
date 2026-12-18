import { Repository } from 'typeorm';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { BillingService, BillerNotAvailableError, QuoteExpiredError } from './billing.service';
import { BillerEntity } from './entities/biller.entity';
import { PromotionEntity } from './entities/promotion.entity';
import { BillQuoteEntity } from './entities/bill-quote.entity';

function makeBiller(overrides: Partial<BillerEntity> = {}): BillerEntity {
  return {
    id: '1',
    code: 'NETCO',
    name: 'NetCo',
    billerType: 'BATCH',
    feeStrategyType: 'TIERED',
    feeConfigJson: JSON.stringify({ tier1Fee: '2.00', tier2Fee: '4.00', threshold: '200.00' }),
    isActive: true,
    inputFields: [
      {
        id: '10',
        billerId: '1',
        fieldName: 'customerId',
        label: 'Customer ID',
        dataType: 'string',
        isRequired: true,
        validationRegex: '^[A-Za-z0-9_-]{4,20}$',
        displayOrder: 1,
      } as BillerEntity['inputFields'][number],
    ],
    createdAt: new Date(),
    updatedAt: null,
    ...overrides,
  } as BillerEntity;
}

describe('BillingService (DB-backed, FR-7/FR-8/FR-16)', () => {
  let billerRepo: jest.Mocked<Pick<Repository<BillerEntity>, 'find' | 'findOne'>> & { manager: { query: jest.Mock } };
  let promoRepo: jest.Mocked<Pick<Repository<PromotionEntity>, 'findOne'>>;
  let quoteRepo: jest.Mocked<Pick<Repository<BillQuoteEntity>, 'findOne' | 'create' | 'save'>>;
  let service: BillingService;

  beforeEach(() => {
    billerRepo = {
      find: jest.fn().mockResolvedValue([makeBiller()]),
      findOne: jest.fn().mockResolvedValue(makeBiller()),
      manager: { query: jest.fn().mockResolvedValue([{ id: '99' }]) },
    } as never;
    promoRepo = { findOne: jest.fn().mockResolvedValue(null) } as never;
    quoteRepo = {
      findOne: jest.fn(),
      create: jest.fn((data: Partial<BillQuoteEntity>) => ({ ...data, id: '' }) as BillQuoteEntity),
      save: jest.fn(async (quote: BillQuoteEntity) => ({ ...quote, id: '42' }) as BillQuoteEntity),
    } as never;
    service = new BillingService(
      billerRepo as never,
      promoRepo as never,
      quoteRepo as never,
      new BillerAdapterFactory(),
    );
  });

  it('lists active billers with input-field definitions (FR-7)', async () => {
    const result = await service.listBillers();
    expect(result).toHaveLength(1);
    expect(result[0].code).toBe('NETCO');
    expect(result[0].services).toEqual([{ serviceCode: 'INTERNET', name: 'Internet', active: true }]);
    expect(result[0].inputFields[0]).toMatchObject({ name: 'customerId', required: true });
    expect(billerRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true } }));
  });

  it('creates and persists a quote with locked amount/total (FR-8)', async () => {
    const result = await service.inquire({
      billerCode: 'netco',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      now: new Date('2026-12-01T10:00:00Z'),
      customerId: '99',
    });
    expect(billerRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { code: 'NETCO' } }));
    expect(quoteRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      customerId: '99',
      billAmount: '200.00',
      quotedFee: '2.00',
      currency: 'EGP',
    }));
    expect(result.quote.quoteId).toBe('42');
    expect(result.quote.totalAmount).toBe('202.00');
    expect(result.quote.expiresAt.toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });

  it('applies a promotion from DB in the Cairo window (FR-16)', async () => {
    promoRepo.findOne.mockResolvedValue({
      id: '5',
      billerId: '1',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      isActive: true,
      createdBy: '99',
      createdAt: new Date(),
    } as PromotionEntity);
    const result = await service.inquire({
      billerCode: 'NETCO',
      subscriberIdentifier: 'cust2000',
      requestedAmount: '200.00',
      now: new Date('2026-12-10T21:30:00Z'),
      customerId: '99',
    });
    expect(result.quote.quotedFee).toBe('0.00');
    expect(result.quote.totalAmount).toBe('200.00');
  });

  it('rejects a disabled biller (FR-8.5)', async () => {
    billerRepo.findOne.mockResolvedValue(makeBiller({ isActive: false }));
    await expect(service.inquire({ billerCode: 'NETCO', subscriberIdentifier: 'cust2000', customerId: '99' })).rejects.toThrow(BillerNotAvailableError);
  });

  it('rejects an expired persisted quote (FR-8.4)', async () => {
    quoteRepo.findOne.mockResolvedValue({
      id: '42',
      billerId: '1',
      billAmount: '200.00',
      quotedFee: '2.00',
      expiresAt: new Date('2026-12-08T10:00:00Z'),
    } as BillQuoteEntity);
    await expect(service.assertQuoteUsable('42', new Date('2026-12-09T00:00:00Z'))).rejects.toThrow(QuoteExpiredError);
  });

  it('flags fee change at payment time after promotion ends (FR-16.6)', async () => {
    promoRepo.findOne.mockResolvedValue({
      billerId: '1',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      isActive: true,
    } as PromotionEntity);
    const quote = {
      id: '42',
      billerId: '1',
      billAmount: '200.00',
      quotedFee: '0.00',
      currency: 'EGP',
    } as BillQuoteEntity;
    const result = await service.evaluateFeeAtPaymentTime(quote, new Date('2026-12-10T22:05:00Z'));
    expect(result.changed).toBe(true);
    expect(result.fee.toString()).toBe('2.00');
    expect(result.total.toString()).toBe('202.00');
  });
});
