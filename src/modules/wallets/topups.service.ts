import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Role } from '../../common/contracts/enums';
import type {
  AccountQueryPort,
  AccountStatusPort,
  ClockPort,
  TransactionRunner,
  WalletLedgerPort,
} from '../../common/contracts/ports';
import {
  ACCOUNT_QUERY_PORT,
  ACCOUNT_STATUS_PORT,
  CLOCK_PORT,
  TRANSACTION_RUNNER,
  WALLET_LEDGER_PORT,
} from '../../common/contracts/tokens';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import {
  AccountNotFoundError,
  AgentCashNotAllowedError,
  InsufficientAgentFundsError,
  InsufficientAvailableBalanceError,
  InvalidCardError,
  InvalidRoleError,
} from '../../common/errors/errors';
import { Money } from '../../common/money/money';
import { roleToActorType } from '../accounts/accounts.service';
import { IDEMPOTENCY_ENDPOINTS } from '../idempotency/idempotency.constants';
import { AgentCashTopUpResult, CardTopUpResult } from './dto/wallets.dto';
import { TopUpLimitService } from './topup-limit.service';
import { PAN_LAST_FOUR_LENGTH, TOPUP_REFERENCE_PREFIX } from './wallets.constants';
import { WalletsService } from './wallets.service';

export interface CardTopUpInput {
  amount: Money;
  pan: string;
  idempotencyKey: string;
}

export interface AgentCashTopUpInput {
  customerMobile: string;
  amount: Money;
  idempotencyKey: string;
}

@Injectable()
export class CardPanValidator {
  private readonly allowed: Set<string>;

  constructor(config: { testPans: string[] }) {
    this.allowed = new Set(config.testPans.map((p) => p.trim()));
  }

  assertValid(pan: string): { last4: string } {
    const normalized = pan.trim();
    if (!this.allowed.has(normalized)) {
      throw new InvalidCardError();
    }
    return {
      last4: normalized.slice(-PAN_LAST_FOUR_LENGTH),
    };
  }
}

@Injectable()
export class TopUpsService {
  constructor(
    private readonly wallets: WalletsService,
    @Inject(ACCOUNT_QUERY_PORT)
    private readonly accounts: AccountQueryPort,
    @Inject(ACCOUNT_STATUS_PORT)
    private readonly status: AccountStatusPort,
    @Inject(WALLET_LEDGER_PORT)
    private readonly ledger: WalletLedgerPort,
    private readonly cap: TopUpLimitService,
    private readonly pan: CardPanValidator,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
  ) {}

  async cardTopUp(actor: AuthenticatedActor, input: CardTopUpInput): Promise<CardTopUpResult> {
    const { last4 } = this.pan.assertValid(input.pan);
    const reference = this.deriveReference(
      actor.accountId,
      IDEMPOTENCY_ENDPOINTS.cardTopUp,
      input.idempotencyKey,
    );

    return this.tx.run(async (manager) => {
      const account = await this.status.assertCanMoveMoney(actor.accountId, manager);
      const wallet = await this.wallets.getWallet(actor.accountId, manager);

      await this.cap.assertWithinDailyCap(
        wallet.id,
        account.verificationLevel,
        input.amount,
        manager,
      );

      const entries = await this.ledger.postTopUp(
        {
          walletId: wallet.id,
          amount: input.amount,
          reference,
          idempotencyKey: reference,
          direction: 'CREDIT',
          actor: { id: actor.accountId, type: roleToActorType(actor.role) },
          triggerSource: 'CARD',
          reason: `Card top-up ****${last4}`,
        },
        manager,
      );

      const balances = await this.ledger.getBalances(wallet.id, manager);

      return {
        reference,
        walletId: wallet.id,
        currency: Money.CURRENCY,
        amount: input.amount.toString(),
        cardLast4: last4,
        availableBalance: balances.available.toString(),
        createdAt: entries[0]?.createdAt ?? this.clock.now(),
      };
    });
  }

  async agentCashTopUp(
    actor: AuthenticatedActor,
    input: AgentCashTopUpInput,
  ): Promise<AgentCashTopUpResult> {
    if (actor.role !== Role.AGENT) {
      throw new AgentCashNotAllowedError();
    }

    const reference = this.deriveReference(
      actor.accountId,
      IDEMPOTENCY_ENDPOINTS.agentCashTopUp,
      input.idempotencyKey,
    );

    return this.tx.run(async (manager) => {
      await this.status.assertCanMoveMoney(actor.accountId, manager);

      const customer = await this.accounts.findByMobile(input.customerMobile, manager);
      if (!customer) {
        throw new AccountNotFoundError('Customer account not found');
      }
      if (customer.role !== Role.CUSTOMER) {
        throw new InvalidRoleError('Target account must have CUSTOMER role');
      }

      await this.status.assertCanMoveMoney(customer.id, manager);

      const customerWallet = await this.wallets.getWallet(customer.id, manager);
      const agentWallet = await this.wallets.getWallet(actor.accountId, manager);

      await this.cap.assertWithinDailyCap(
        customerWallet.id,
        customer.verificationLevel,
        input.amount,
        manager,
      );

      const actorAudit = { id: actor.accountId, type: roleToActorType(actor.role) };

      const creditEntries = await this.ledger.postTopUp(
        {
          walletId: customerWallet.id,
          amount: input.amount,
          reference,
          idempotencyKey: reference,
          direction: 'CREDIT',
          actor: actorAudit,
          triggerSource: 'AGENT_CASH',
          reason: `Agent cash top-up for customer ${customer.id}`,
        },
        manager,
      );

      try {
        await this.ledger.postTopUp(
          {
            walletId: agentWallet.id,
            amount: input.amount,
            reference,
            idempotencyKey: reference,
            direction: 'DEBIT',
            actor: actorAudit,
            triggerSource: 'AGENT_CASH',
            reason: `Agent cash top-up debit to customer ${customer.id}`,
          },
          manager,
        );
      } catch (error) {
        if (error instanceof InsufficientAvailableBalanceError) {
          throw new InsufficientAgentFundsError();
        }
        throw error;
      }

      const customerBalances = await this.ledger.getBalances(customerWallet.id, manager);
      const agentBalances = await this.ledger.getBalances(agentWallet.id, manager);

      return {
        reference,
        currency: Money.CURRENCY,
        amount: input.amount.toString(),
        customerWalletId: customerWallet.id,
        customerAvailableBalance: customerBalances.available.toString(),
        agentWalletId: agentWallet.id,
        agentAvailableBalance: agentBalances.available.toString(),
        createdAt: creditEntries[0]?.createdAt ?? this.clock.now(),
      };
    });
  }

  private deriveReference(actorId: Id, endpoint: string, key: string): string {
    const hash = createHash('sha256')
      .update(`${actorId}|${endpoint}|${key}`)
      .digest('hex')
      .slice(0, 32);
    return `${TOPUP_REFERENCE_PREFIX}${hash}`;
  }
}
