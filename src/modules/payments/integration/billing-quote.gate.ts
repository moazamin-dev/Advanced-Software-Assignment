import { Injectable } from '@nestjs/common';
import { Money } from '../../../common/money/money';
import { BillingService } from '../../billing/billing.service';
import { BillQuoteEntity } from '../../billing/entities/bill-quote.entity';
import { BillerEntity } from '../../billing/entities/biller.entity';
import { DEFAULT_BILLERS, findBillerByCode } from '../../billing/billers/biller.catalog';
import { QuoteRecord } from '../../billing/quotes/quote';
import {
  BillerMode,
  FeeEvaluation,
  QuoteForPayment,
  QuoteGate,
} from '../orchestration/payment-orchestration';
import { PaymentUnitOfWork } from '../persistence/payment-unit-of-work';

function isQuoteRecord(quote: BillQuoteEntity | QuoteRecord): quote is QuoteRecord {
  return 'quoteId' in quote;
}

@Injectable()
export class BillingQuoteGate implements QuoteGate {
  constructor(
    private readonly billingService: BillingService,
    private readonly unitOfWork: PaymentUnitOfWork,
  ) {}

  async loadUsable(quoteId: string, now: Date): Promise<QuoteForPayment> {
    const quote = await this.billingService.assertQuoteUsable(quoteId, now);

    if (isQuoteRecord(quote)) {
      const definition = findBillerByCode(quote.billerCode, DEFAULT_BILLERS);
      return this.toQuoteForPayment({
        quoteId: quote.quoteId,
        billerCode: quote.billerCode,
        billerMode: (definition?.billerType ?? 'LIVE') as BillerMode,
        subscriberIdentifier: quote.subscriberIdentifier,
        principal: Money.parse(quote.billAmount),
        quotedFee: Money.parse(quote.quotedFee),
        quotedTotal: Money.parse(quote.billAmount).add(Money.parse(quote.quotedFee)),
        expiresAt: quote.expiresAt,
      });
    }

    const biller = quote.biller ?? (await this.unitOfWork.manager.getRepository(BillerEntity).findOne({
      where: { id: quote.billerId },
    }));
    if (!biller) throw new Error(`Biller unavailable: ${quote.billerId}`);
    const principal = Money.parse(String(quote.billAmount));
    const quotedFee = Money.parse(String(quote.quotedFee));
    return this.toQuoteForPayment({
      quoteId: String(quote.id),
      billerId: String(quote.billerId),
      billerCode: biller.code,
      billerMode: biller.billerType as BillerMode,
      subscriberIdentifier: quote.subscriberIdentifier,
      principal,
      quotedFee,
      quotedTotal: principal.add(quotedFee),
      expiresAt: quote.expiresAt,
    });
  }

  async evaluateFee(quote: QuoteForPayment, now: Date): Promise<FeeEvaluation> {
    // BillingService owns fee/promotion rules.
    if (!quote.billerId) {
      const evaluated = await this.billingService.evaluateFeeAtPaymentTime(
        {
          quoteId: quote.quoteId,
          billerCode: quote.billerCode,
          subscriberIdentifier: quote.subscriberIdentifier,
          billAmount: quote.principal.roundToCents().toString(),
          quotedFee: quote.quotedFee.roundToCents().toString(),
          totalAmount: quote.quotedTotal.roundToCents().toString(),
          currency: 'EGP',
          createdAt: now,
          expiresAt: quote.expiresAt,
        },
        now,
      );
      return { fee: evaluated.fee, total: evaluated.total, changed: evaluated.changed };
    }
    const quoteLike: BillQuoteEntity = {
      id: quote.quoteId,
      billerId: quote.billerId,
      billAmount: quote.principal.roundToCents().toString(),
      quotedFee: quote.quotedFee.roundToCents().toString(),
      currency: 'EGP',
      expiresAt: quote.expiresAt,
    } as BillQuoteEntity;
    const evaluated = await this.billingService.evaluateFeeAtPaymentTime(quoteLike, now);
    return {
      fee: evaluated.fee,
      total: evaluated.total,
      changed: evaluated.changed,
    };
  }

  private toQuoteForPayment(quote: QuoteForPayment): QuoteForPayment {
    return {
      ...quote,
      principal: quote.principal.roundToCents(),
      quotedFee: quote.quotedFee.roundToCents(),
      quotedTotal: quote.quotedTotal.roundToCents(),
    };
  }
}
