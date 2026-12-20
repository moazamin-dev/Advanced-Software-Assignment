import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Money } from '../../common/money/money';
import { BillerServiceKind, BillerType } from '../../common/contracts/enums';
import type { RuntimeConfigPort } from '../../common/contracts/ports';
import { RUNTIME_CONFIG_PORT } from '../../common/contracts/tokens';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { InvalidSubscriberError, BillerUnavailableError } from '../../integrations/billers/stub-biller.adapter';
import { BillerFacade } from '../../biller-integration/facade/biller.facade';
import { BillerAdapterNotFoundError } from '../../biller-integration/contracts';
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
  /** Authenticated account that owns the quote (customer, or agent acting for a customer). */
  customerId: string;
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
    @Optional()
    @Inject(RUNTIME_CONFIG_PORT)
    private readonly runtimeConfig?: RuntimeConfigPort,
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

    const inquiry = await this.callAdapter(biller.code, request, biller.billerType);
    const principal = inquiry.billAmount.roundToCents();
    assertAmountWithinSinglePaymentLimits(principal);

    const now = request.now ?? new Date();
    const effectiveFee = await this.effectiveFeeConfig(biller, request.serviceCode);
    const feeStrategy = buildFeeStrategy(effectiveFee.type, effectiveFee.config);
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
      customerId: request.customerId,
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

  private async callAdapter(billerCode: string, request: InquiryRequest, billerType?: BillerType) {
    // Batch billers (NetCo) have no live inquiry endpoint: the batch adapter either is not
    // registered or rejects live inquiry, so they use the deterministic local adapter instead
    // of the live BillerFacade. Payments still go through the batch flow.
    if (!this.memoryMode && this.billerFacade && billerType !== BillerType.BATCH) {
      try {
        return await this.callLiveAdapter(billerCode, request);
      } catch (err) {
        // A catalog-added biller may not have an integration adapter yet:
        // fall back to the deterministic demo adapter instead of a 503.
        if (!(err instanceof BillerAdapterNotFoundError)) throw err;
      }
    }
    return this.inquireViaFactory(billerCode, request);
  }

  private async inquireViaFactory(billerCode: string, request: InquiryRequest) {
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
      if (err instanceof BillerAdapterNotFoundError || err instanceof BillerNotAvailableError) throw err;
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
      const effectiveFee = await this.effectiveFeeConfig(biller);
      feeStrategyType = effectiveFee.type;
      feeConfig = effectiveFee.config;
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

  /**
   * The biller row stays authoritative; runtime `fees.*` values from
   * system_configurations are used only when the row has no usable fee config
   * (FR-24). This keeps `PATCH /admin/billers/:id` effective while making the
   * config keys useful for seeded/placeholder rows.
   */
  private async effectiveFeeConfig(
    biller: BillerEntity,
    serviceCode?: string,
  ): Promise<{ type: FeeStrategyType; config: FeeConfig }> {
    const type = this.normalizeFeeStrategy(biller.feeStrategyType);
    const billerConfig = this.parseFeeConfig(biller.feeConfigJson) as unknown as FeeConfig;
    if (this.hasUsableFeeConfig(type, billerConfig)) return { type, config: billerConfig };
    if (!this.runtimeConfig) return { type, config: billerConfig };
    const kind = this.serviceKindFor(biller, serviceCode);
    if (!kind || this.expectedFeeStrategy(kind) !== type) return { type, config: billerConfig };
    try {
      const config = await this.runtimeConfig.getFeeConfig(kind);
      return Object.keys(config).length ? { type, config: config as unknown as FeeConfig } : { type, config: billerConfig };
    } catch {
      return { type, config: billerConfig };
    }
  }

  private hasUsableFeeConfig(type: FeeStrategyType, config: FeeConfig): boolean {
    const isMoney = (value: unknown): boolean => {
      if (value === undefined || value === null || value === '') return false;
      try {
        Money.parse(String(value));
        return true;
      } catch {
        return false;
      }
    };
    switch (type) {
      case 'FIXED':
        return isMoney((config as { fee?: string }).fee);
      case 'PERCENTAGE': {
        const rate = (config as { rate?: string }).rate;
        return (
          rate !== undefined &&
          rate !== null &&
          /^\d+(\.\d+)?$/.test(String(rate)) &&
          isMoney((config as { minimumFee?: string }).minimumFee)
        );
      }
      case 'TIERED':
        return (
          isMoney((config as { tier1Fee?: string }).tier1Fee) &&
          isMoney((config as { tier2Fee?: string }).tier2Fee) &&
          isMoney((config as { threshold?: string }).threshold)
        );
    }
  }

  private serviceKindFor(biller: BillerEntity, serviceCode?: string): BillerServiceKind | undefined {
    const services = biller.services ?? [];
    const service =
      (serviceCode ? services.find((s) => s.code === serviceCode) : undefined) ??
      services.find((s) => s.isActive !== false) ??
      services[0];
    const kind = (service as { serviceKind?: BillerServiceKind } | undefined)?.serviceKind;
    return kind ?? this.serviceKindForBiller(biller.code);
  }

  private serviceKindForBiller(billerCode: string): BillerServiceKind | undefined {
    switch (billerCode.toUpperCase()) {
      case 'ELECTROCO':
        return BillerServiceKind.ELECTRICITY;
      case 'AQUACO':
        return BillerServiceKind.WATER;
      case 'TOPUPNET':
        return BillerServiceKind.MOBILE_TOPUP;
      case 'NETCO':
        return BillerServiceKind.INTERNET;
      default:
        return undefined;
    }
  }

  private expectedFeeStrategy(kind: BillerServiceKind): FeeStrategyType {
    switch (kind) {
      case BillerServiceKind.ELECTRICITY:
      case BillerServiceKind.WATER:
        return 'FIXED';
      case BillerServiceKind.MOBILE_TOPUP:
        return 'PERCENTAGE';
      case BillerServiceKind.INTERNET:
        return 'TIERED';
    }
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
