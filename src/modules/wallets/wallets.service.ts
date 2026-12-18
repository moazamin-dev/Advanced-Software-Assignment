import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  PaymentStatusPort,
  TransactionRunner,
  WalletLedgerPort,
} from '../../common/contracts/ports';
import type { WalletsRepository } from '../../common/contracts/repositories';
import {
  PAYMENT_STATUS_PORT,
  TRANSACTION_RUNNER,
  WALLET_LEDGER_PORT,
  WALLETS_REPOSITORY,
} from '../../common/contracts/tokens';
import type {
  AuthenticatedActor,
  Id,
  WalletBalanceView,
  WalletView,
} from '../../common/contracts/views';
import { WalletNotFoundError, WalletNotOwnedError } from '../../common/errors/errors';
import { buildPage, PageQueryDto, PageResponse } from '../../common/pagination/pagination';
import { LedgerEntryResponse } from './dto/wallets.dto';
import { WALLET_CURRENCY } from './wallets.constants';

@Injectable()
export class WalletsService {
  constructor(
    @Inject(WALLETS_REPOSITORY)
    private readonly wallets: WalletsRepository,
    @Inject(WALLET_LEDGER_PORT)
    private readonly ledger: WalletLedgerPort,
    @Inject(TRANSACTION_RUNNER)
    private readonly tx: TransactionRunner,
    @Inject(PAYMENT_STATUS_PORT)
    private readonly paymentStatus: PaymentStatusPort,
  ) {}

  async ensureWallet(accountId: Id, manager?: EntityManager): Promise<WalletView> {
    const execute = async (m: EntityManager): Promise<WalletView> => {
      const existing = await this.wallets.findByAccountId(accountId, m);
      if (existing) {
        return existing;
      }
      return this.wallets.insert({ accountId, currency: WALLET_CURRENCY }, m);
    };

    if (manager) {
      return execute(manager);
    }
    return this.tx.run(execute);
  }

  async getWallet(accountId: Id, manager?: EntityManager): Promise<WalletView> {
    const wallet = await this.wallets.findByAccountId(accountId, manager);
    if (!wallet) {
      throw new WalletNotFoundError();
    }
    return wallet;
  }

  async getBalances(actor: AuthenticatedActor): Promise<WalletBalanceView> {
    const wallet = await this.getWallet(actor.accountId);
    this.assertOwnership(actor, wallet);
    const snapshot = await this.ledger.getBalances(wallet.id);
    return {
      walletId: wallet.id,
      currency: snapshot.currency,
      available: snapshot.available.toString(),
      held: snapshot.held.toString(),
    };
  }

  async getHistory(
    actor: AuthenticatedActor,
    query: PageQueryDto,
  ): Promise<PageResponse<LedgerEntryResponse>> {
    const wallet = await this.getWallet(actor.accountId);
    this.assertOwnership(actor, wallet);

    const offset = (query.page - 1) * query.limit;
    const entries = await this.ledger.listEntries(wallet.id, {
      limit: query.limit + 1,
      offset,
    });

    const page = buildPage(entries, query.page, query.limit);
    const mapped: LedgerEntryResponse[] = await Promise.all(
      page.data.map(async (entry) => ({
        id: entry.id,
        type: entry.type,
        bucket: entry.bucket,
        amount: entry.amount,
        direction: entry.direction,
        currency: entry.currency,
        reference: entry.reference,
        paymentStatus: await this.paymentStatus.getStatus(entry.reference),
        createdAt: entry.createdAt,
      })),
    );

    return {
      data: mapped,
      page: page.page,
      limit: page.limit,
      hasNext: page.hasNext,
    };
  }

  private assertOwnership(actor: AuthenticatedActor, wallet: WalletView): void {
    if (wallet.accountId !== actor.accountId) {
      throw new WalletNotOwnedError();
    }
  }
}
