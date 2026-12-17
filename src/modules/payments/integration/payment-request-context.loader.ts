import { Injectable } from '@nestjs/common';
import { cairoBusinessDate } from '../../../common/time/cairo';
import { Money } from '../../../common/money/money';
import { BillingService } from '../../billing/billing.service';
import { BillQuoteEntity } from '../../billing/entities/bill-quote.entity';
import { QuoteRecord } from '../../billing/quotes/quote';
import { FraudAccount, VerificationLevel } from '../../fraud/fraud-check';
import {
  PayBillFraudInput,
  PayerRole,
} from '../orchestration/payment-orchestration';
import { PaymentUnitOfWork } from '../persistence/payment-unit-of-work';

export interface CreatePaymentRequest {
  readonly quoteId: string;
  readonly payerId?: string;
  readonly customerId?: string;
}

export interface PaymentRequestContext {
  readonly actorId: string;
  readonly customerId: string;
  readonly payerId: string;
  readonly payerRole: PayerRole;
  readonly payerWalletId: string;
  readonly fraud: PayBillFraudInput;
}

export class PaymentAccountNotFoundError extends Error {
  constructor(id: string) {
    super(`Account not found: ${id}`);
    this.name = 'PaymentAccountNotFoundError';
  }
}

interface AccountRow {
  id?: string;
  role?: string;
  verification_level?: string;
  status?: string;
  blocked_until?: Date | string | null;
}

function isQuoteRecord(quote: BillQuoteEntity | QuoteRecord): quote is QuoteRecord {
  return 'quoteId' in quote;
}

@Injectable()
export class PaymentRequestContextLoader {
  constructor(
    private readonly billingService: BillingService,
    private readonly unitOfWork: PaymentUnitOfWork,
  ) {}

  async load(request: CreatePaymentRequest, now: Date): Promise<PaymentRequestContext> {
    const quote = await this.billingService.assertQuoteUsable(request.quoteId, now);
    const customerId = isQuoteRecord(quote)
      ? request.customerId ?? (await this.placeholderCustomerId())
      : String(quote.customerId);
    const customer = await this.account(customerId);
    const payerId = request.payerId ?? customerId;
    const payer = payerId === customerId ? customer : await this.account(payerId);
    const role = String(payer.role ?? 'CUSTOMER');
    if (role !== 'CUSTOMER' && role !== 'AGENT') {
      throw new PaymentAccountNotFoundError(payerId);
    }
    const payerWalletId = await this.ensureWallet(payerId);
    const day = cairoBusinessDate(now);

    const velocityRows = await this.unitOfWork.manager.query(
      `SELECT COUNT(*)::int AS count
         FROM payments
        WHERE customer_id = $1 AND created_at >= $2`,
      [customerId, new Date(now.getTime() - 60_000)],
    );
    const dailyRows = await this.unitOfWork.manager.query(
      `SELECT COALESCE(SUM(principal_amount), 0)::text AS total
         FROM payments
        WHERE customer_id = $1
          AND cairo_business_date = $2
          AND state IN ('FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'UNKNOWN')`,
      [customerId, day],
    );

    const fraudCustomer: FraudAccount = {
      accountId: customerId,
      status: String(customer.status ?? 'ACTIVE'),
      blockedUntil: customer.blocked_until ? new Date(customer.blocked_until) : null,
      verificationLevel: (customer.verification_level === 'VERIFIED'
        ? 'VERIFIED'
        : 'BASIC') as VerificationLevel,
    };

    return {
      actorId: payerId,
      customerId,
      payerId,
      payerRole: role as PayerRole,
      payerWalletId,
      fraud: {
        customer: fraudCustomer,
        initiatedRequestsInLast60Seconds: Number(velocityRows?.[0]?.count ?? 0),
        dailyConsumedPrincipal: Money.parse(String(dailyRows?.[0]?.total ?? '0')),
      },
    };
  }

  private async account(id: string): Promise<AccountRow> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT id::text AS id, role, verification_level, status, blocked_until
         FROM accounts
        WHERE id = $1`,
      [id],
    );
    const account = rows?.[0] as AccountRow | undefined;
    if (!account) throw new PaymentAccountNotFoundError(id);
    return account;
  }

  private async ensureWallet(accountId: string): Promise<string> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT id::text AS id FROM wallets WHERE account_id = $1`,
      [accountId],
    );
    if (rows?.[0]?.id) return String(rows[0].id);

    const inserted = await this.unitOfWork.manager.query(
      `INSERT INTO wallets (account_id) VALUES ($1)
       ON CONFLICT (account_id) DO NOTHING
       RETURNING id::text AS id`,
      [accountId],
    );
    if (!inserted?.[0]?.id) {
      const existing = await this.unitOfWork.manager.query(
        `SELECT id::text AS id FROM wallets WHERE account_id = $1`,
        [accountId],
      );
      if (existing?.[0]?.id) return String(existing[0].id);
    }
    throw new Error(`Unable to resolve wallet for account ${accountId}`);
  }

  private async placeholderCustomerId(): Promise<string> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT id::text AS id FROM accounts WHERE mobile_number = '00000000000' LIMIT 1`,
    );
    if (!rows?.[0]?.id) throw new PaymentAccountNotFoundError('00000000000');
    return String(rows[0].id);
  }
}
