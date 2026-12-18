import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Money } from '../../common/money/money';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { InvalidSubscriberError, BillerUnavailableError } from '../../integrations/billers/stub-biller.adapter';
import { BillerFacade } from '../../biller-integration/facade/biller.facade';
import { BillerEntity } from './entities/biller.entity';
import { PromotionEntity } from './entities/promotion.entity';
import { BillQuoteEntity } from './entities/bill-quote.entity';
import { BillerDefinition } from './billers/biller.types';
import { DEFAULT_BILLERS, findBillerByCode, listActiveBillers, validateSubscriberInput } from './billers/biller.catalog';
import { FeeConfig, FeeStrategyType, buildFeeStrategy } from './fees/fee-strategy';
import { PromotionRecord, applyPromotion } from './promotions/promotion';
import { QuoteRecord, assertAmountWithinSinglePaymentLimits, computeQuoteExpiry } from './quotes/quote';

export interface InquiryRequest {
  billerCode: string;
  serviceCode?: string;
  subscriberIdentifier: string;
  requestedAmount?: string;
  now?: Date;
  customerId?: string; // TODO(auth): derive from authenticated principal
}

export interface InquiryResponse {
  quote: {
    quoteId: string;
    billerCode: string;
    serviceCode?: string;
    subscriberIdentifier: string;
    billAmount: string;
    quotedFee: string;
    totalAmount: string;
    currency: 'EGP';
    expiresAt: Date;
    createdAt: Date;
  };
  biller: { code: string; name: string };
  serviceCode?: string;
}

export class QuoteNotFoundError extends Error {
  constructor(quoteId: string) {
    super(`Quote not found: ${quoteId}`);
    this.name = 'QuoteNotFoundError';
  }
}

export class QuoteExpiredError extends Error {
  constructor() {
    super('Quote expired');
    this.name = 'QuoteExpiredError';
  }
}

export class BillerNotAvailableError extends Error {
  constructor(code: string) {
    super(`Biller unavailable: ${code}`);
    this.name = 'BillerNotAvailableError';
  }
}

export class AmountOutOfRangeError extends Error {
  constructor() {
    super('Amount is outside the allowed single-payment limits (5.00 - 10000.00 EGP)');
    this.name = 'AmountOutOfRangeError';
  }
}

/**
 * Billing service for FR-7/FR-8/FR-16.
 * - DB-backed when TypeORM repositories are injected (Nest runtime).
 * - In-memory fallback when constructed with (adapterFactory, billers, promotions) for unit tests / pure-domain use.
 */
@Injectable()
export class BillingService {
  private readonly inMemoryQuotes = new Map<string, QuoteRecord>();
  private memoryMode: boolean;
  private memBillers: BillerDefinition[];
  private memPromotions: PromotionRecord[];

  constructor(
    @Optional() @InjectRepository(BillerEntity) private readonly billerRepo?: Repository<BillerEntity>,
    @Optional() @InjectRepository(PromotionEntity) private readonly promoRepo?: Repository<PromotionEntity>,
    @Optional() @InjectRepository(BillQuoteEntity) private readonly quoteRepo?: Repository<BillQuoteEntity>,
    @Optional() private adapterFactory?: BillerAdapterFactory,
    @Optional() private readonly billerFacade?: BillerFacade,
  ) {
    this.memoryMode = false;
    this.memBillers = DEFAULT_BILLERS;
    this.memPromotions = [];
    this.adapterFactory = this.adapterFactory ?? new BillerAdapterFactory();
  }

  /** Pure in-memory instance for unit tests / domain use (no DB). */
  static inMemory(
    adapterFactory: BillerAdapterFactory,
    billers: BillerDefinition[] = DEFAULT_BILLERS,
    promotions: PromotionRecord[] = [],
  ): BillingService {
    const svc = new BillingService();
    svc.memoryMode = true;
    svc.adapterFactory = adapterFactory;
    svc.memBillers = billers;
    svc.memPromotions = promotions;
    return svc;
  }

  async listBillers(): Promise<BillerDefinition[]> {
    if (this.memoryMode) return listActiveBillers(this.memBillers);
    const billers = await this.billerRepo!.find({
      where: { isActive: true },
      relations: { services: { inputFields: true } },
      order: { code: 'ASC' },
    });
    return billers.map((b) => this.toDefinition(b));
  }

  async inquire(request: InquiryRequest): Promise<InquiryResponse> {
    if (this.memoryMode) return this.inquireInMemory(request);
    return this.inquireDb(request);
  }

  private async inquireInMemory(request: InquiryRequest): Promise<InquiryResponse> {
    const biller = findBillerByCode(request.billerCode, this.memBillers);
    if (!biller || !biller.active) throw new BillerNotAvailableError(request.billerCode);

    validateSubscriberInput(biller, {
      subscriberIdentifier: request.subscriberIdentifier,
      [biller.inputFields[0]?.name ?? 'subscriberIdentifier']: request.subscriberIdentifier,
      ...(request.requestedAmount ? { requestedAmount: request.requestedAmount } : {}),
    });

    const inquiry = await this.callAdapter(biller.code, request);
    const principal = inquiry.billAmount.roundToCents();
    assertAmountWithinSinglePaymentLimits(principal);

    const now = request.now ?? new Date();
    const feeStrategy = buildFeeStrategy(biller.feeStrategyType as FeeStrategyType, biller.feeConfig as unknown as FeeConfig);
    const rawFee = feeStrategy.calculate(principal);
    const promotion = this.memPromotions.find((p) => p.billerCode === biller.code && p.active) ?? null;
    const fee = applyPromotion(principal, rawFee, promotion, now).roundToCents();
    const total = principal.add(fee).roundToCents();
    const quoteId = randomUUID();
    const quote = {
      quoteId,
      billerCode: biller.code,
      serviceCode: request.serviceCode ?? biller.services[0]?.serviceCode,
      subscriberIdentifier: request.subscriberIdentifier,
      billAmount: principal.toString(),
      quotedFee: fee.toString(),
      totalAmount: total.toString(),
      currency: 'EGP' as const,
      createdAt: now,
      expiresAt: computeQuoteExpiry(now),
    };
    this.inMemoryQuotes.set(quoteId, quote);
    return {
      quote: { ...quote, serviceCode: quote.serviceCode ?? undefined },
      biller: { code: biller.code, name: biller.name },
      serviceCode: quote.serviceCode,
    };
  }

  private async inquireDb(request: InquiryRequest): Promise<InquiryResponse> {
    const biller = await this.billerRepo!.findOne({
      where: { code: request.billerCode.toUpperCase() },
      relations: { services: { inputFields: true } },
    });
    if (!biller || !biller.isActive) {
      throw new BillerNotAvailableError(request.billerCode);
    }

    this.validateSubscriberInput(biller, {
      subscriberIdentifier: request.subscriberIdentifier,
      [this.inputFieldsFor(biller)[0]?.fieldName ?? 'subscriberIdentifier']: request.subscriberIdentifier,
      ...(request.requestedAmount ? { requestedAmount: request.requestedAmount } : {}),
    });

    const inquiry = await this.callAdapter(biller.code, request);
    const principal = inquiry.billAmount.roundToCents();
    assertAmountWithinSinglePaymentLimits(principal);

    const now = request.now ?? new Date();
    const feeStrategy = buildFeeStrategy(
      this.normalizeFeeStrategy(biller.feeStrategyType),
      this.parseFeeConfig(biller.feeConfigJson) as unknown as FeeConfig,
    );
    const rawFee = feeStrategy.calculate(principal);
    const promoEntity = await this.promoRepo!.findOne({
      where: { billerId: biller.id, isActive: true },
      order: { createdAt: 'DESC' },
    });
    const promotion: PromotionRecord | null = promoEntity
      ? {
          billerCode: biller.code,
          startDate: String(promoEntity.startDate),
          endDate: String(promoEntity.endDate),
          active: promoEntity.isActive,
        }
      : null;
    const fee = applyPromotion(principal, rawFee, promotion, now).roundToCents();
    const total = principal.add(fee).roundToCents();

    const quote = this.quoteRepo!.create({
      customerId: request.customerId ?? (await this.getPlaceholderCustomerId()),
      billerId: biller.id,
      subscriberIdentifier: request.subscriberIdentifier,
      billAmount: principal.toString(),
      quotedFee: fee.toString(),
      currency: 'EGP',
      expiresAt: computeQuoteExpiry(now),
      createdAt: now,
    });
    const saved = await this.quoteRepo!.save(quote);

    return {
      quote: {
        quoteId: String(saved.id),
        billerCode: biller.code,
        serviceCode: request.serviceCode ?? findBillerByCode(biller.code, DEFAULT_BILLERS)?.services[0]?.serviceCode,
        subscriberIdentifier: request.subscriberIdentifier,
        billAmount: principal.toString(),
        quotedFee: fee.toString(),
        totalAmount: total.toString(),
        currency: 'EGP',
        expiresAt: saved.expiresAt,
        createdAt: saved.createdAt,
      },
      biller: { code: biller.code, name: biller.name },
      serviceCode: request.serviceCode,
    };
  }

  private async callAdapter(billerCode: string, request: InquiryRequest) {
    if (!this.memoryMode && this.billerFacade) {
      return this.callLiveAdapter(billerCode, request);
    }
    try {
      return await this.adapterFactory!.getAdapter(billerCode).inquire({
        billerCode,
        subscriberIdentifier: request.subscriberIdentifier,
        requestedAmount: request.requestedAmount,
      });
    } catch (err) {
      if (err instanceof InvalidSubscriberError || err instanceof BillerUnavailableError || err instanceof BillerNotAvailableError) throw err;
      if (err instanceof Error && err.message.includes('required')) throw err;
      throw new BillerUnavailableError(billerCode);
    }
  }

  /** Bridges DB billing onto the real biller-integration adapters (FR-15). */
  private async callLiveAdapter(billerCode: string, request: InquiryRequest) {
    const definition = findBillerByCode(billerCode, DEFAULT_BILLERS);
    const serviceCode =
      request.serviceCode ?? definition?.services[0]?.serviceCode ?? billerCode;
    const fieldName = definition?.inputFields[0]?.name ?? 'subscriberIdentifier';
    const inputFields: Record<string, string> = {
      [fieldName]: request.subscriberIdentifier,
      ...(request.requestedAmount ? { requestedAmount: request.requestedAmount } : {}),
    };
    try {
      const quote = await this.billerFacade!.inquire({
        billerCode,
        serviceCode,
        subscriberIdentifier: request.subscriberIdentifier,
        inputFields,
      });
      return {
        subscriberIdentifier: quote.subscriberIdentifier,
        billAmount: Money.parse(quote.billAmount),
        currency: 'EGP' as const,
        billerReference: quote.quoteId,
      };
    } catch (err) {
      if (err instanceof BillerNotAvailableError) throw err;
      if (err instanceof Error) {
        throw new BillerUnavailableError(billerCode);
      }
      throw new BillerUnavailableError(billerCode);
    }
  }

  async assertQuoteUsable(quoteId: string, now: Date = new Date()): Promise<BillQuoteEntity | QuoteRecord> {
    if (this.memoryMode) {
      const quote = this.inMemoryQuotes.get(quoteId);
      if (!quote) throw new QuoteNotFoundError(quoteId);
      if (now.getTime() > quote.expiresAt.getTime()) throw new QuoteExpiredError();
      return quote;
    }
    const quote = await this.quoteRepo!.findOne({ where: { id: quoteId }, relations: { biller: true } });
    if (!quote) throw new QuoteNotFoundError(quoteId);
    if (now.getTime() > quote.expiresAt.getTime()) throw new QuoteExpiredError();
    return quote;
  }

  async evaluateFeeAtPaymentTime(quote: BillQuoteEntity | QuoteRecord, now: Date = new Date()): Promise<{ fee: Money; total: Money; changed: boolean }> {
    const isQuoteRecord = (q: BillQuoteEntity | QuoteRecord): q is QuoteRecord => 'quoteId' in q;
    const billerCode = isQuoteRecord(quote) ? quote.billerCode : undefined;
    const billerId = isQuoteRecord(quote) ? undefined : quote.billerId;
    let feeStrategyType: FeeStrategyType;
    let feeConfig: FeeConfig;
    let code: string;
    if (this.memoryMode || isQuoteRecord(quote)) {
      const biller = findBillerByCode(billerCode ?? '', this.memBillers);
      if (!biller) throw new BillerNotAvailableError(String(billerCode));
      feeStrategyType = biller.feeStrategyType as FeeStrategyType;
      feeConfig = biller.feeConfig as unknown as FeeConfig;
      code = biller.code;
    } else {
      const biller = await this.billerRepo!.findOne({ where: { id: billerId! } });
      if (!biller) throw new BillerNotAvailableError(String(billerId));
      feeStrategyType = this.normalizeFeeStrategy(biller.feeStrategyType);
      feeConfig = this.parseFeeConfig(biller.feeConfigJson) as unknown as FeeConfig;
      code = biller.code;
    }
    const principal = Money.parse(isQuoteRecord(quote) ? quote.billAmount : quote.billAmount);
    const rawFee = buildFeeStrategy(feeStrategyType, feeConfig).calculate(principal);
    const promotion: PromotionRecord | null = this.memoryMode
      ? this.memPromotions.find((p) => p.billerCode === code && p.active) ?? null
      : await this.resolveDbPromotion(code);
    const fee = applyPromotion(principal, rawFee, promotion, now).roundToCents();
    const total = principal.add(fee).roundToCents();
    const quotedFee = Money.parse(isQuoteRecord(quote) ? quote.quotedFee : quote.quotedFee);
    const quotedTotal = principal.add(quotedFee).roundToCents();
    return { fee, total, changed: fee.toString() !== quotedFee.toString() || total.toString() !== quotedTotal.toString() };
  }

  private async resolveDbPromotion(billerCode: string): Promise<PromotionRecord | null> {
    const biller = await this.billerRepo!.findOne({ where: { code: billerCode } });
    if (!biller) return null;
    const entity = await this.promoRepo!.findOne({ where: { billerId: biller.id, isActive: true }, order: { createdAt: 'DESC' } });
    return entity ? { billerCode, startDate: String(entity.startDate), endDate: String(entity.endDate), active: entity.isActive } : null;
  }

  private parseFeeConfig(json: string | null): Record<string, string> {
    if (!json) return {};
    try {
      return JSON.parse(json) as Record<string, string>;
    } catch {
      return {};
    }
  }

  private async getPlaceholderCustomerId(): Promise<string> {
    const rows = await this.billerRepo!.manager.query(
      `SELECT id FROM accounts WHERE mobile_number = $1 LIMIT 1`,
      ['00000000000'],
    );
    if (!rows?.[0]?.id) {
      throw new Error('Missing placeholder account. Run migrations/seed. TODO(auth): use authenticated customer.');
    }
    return String(rows[0].id);
  }

  private validateSubscriberInput(biller: BillerEntity, payload: Record<string, unknown>): void {
    for (const field of this.inputFieldsFor(biller)) {
      const value = payload[field.fieldName];
      if (field.isRequired && (value === undefined || value === null || String(value).trim() === '')) {
        throw new Error(`Missing required field: ${field.fieldName}`);
      }
      if (value !== undefined && value !== null && field.validationRegex) {
        const re = new RegExp(field.validationRegex);
        if (!re.test(String(value))) {
          throw new Error(`Invalid field format: ${field.fieldName}`);
        }
      }
    }
  }

  private inputFieldsFor(
    b: BillerEntity,
  ): NonNullable<BillerEntity['inputFields']> {
    if (b.inputFields?.length) return b.inputFields;
    return (b.services ?? [])
      .filter((service) => service.isActive !== false)
      .flatMap((service) =>
        (service.inputFields ?? []).map((field) => ({
          id: field.id,
          billerId: b.id,
          serviceId: field.serviceId,
          fieldName: field.fieldName,
          label: field.label,
          dataType: field.dataType,
          isRequired: field.isRequired,
          validationRegex: field.validationRegex,
          displayOrder: field.displayOrder,
        })),
      )
      .sort((a, b2) => a.displayOrder - b2.displayOrder);
  }

  private normalizeFeeStrategy(type: string): FeeStrategyType {
    if (type === 'PERCENT_MIN' || type === 'PERCENTAGE') return 'PERCENTAGE';
    return type as FeeStrategyType;
  }

  private toDefinition(b: BillerEntity): BillerDefinition {
    const dbServices = (b.services ?? [])
      .filter((service) => service.isActive !== false)
      .map((service) => ({
        serviceCode: service.code,
        name: service.name,
        active: service.isActive !== false,
      }));
    return {
      code: b.code,
      name: b.name,
      billerType: b.billerType as BillerDefinition['billerType'],
      active: b.isActive,
      feeStrategyType: this.normalizeFeeStrategy(b.feeStrategyType) as BillerDefinition['feeStrategyType'],
      feeConfig: this.parseFeeConfig(b.feeConfigJson),
      services: dbServices.length > 0 ? dbServices : findBillerByCode(b.code, DEFAULT_BILLERS)?.services ?? [],
      inputFields: this.inputFieldsFor(b).map((f) => ({
        name: f.fieldName,
        label: f.label,
        dataType: f.dataType,
        required: f.isRequired,
        validationRegex: f.validationRegex ?? undefined,
      })),
    };
  }
}
