import type { EntityManager } from 'typeorm';
import { Money } from '../money/money';
import { AccountStatus, BillerServiceKind, VerificationLevel } from './enums';
import {
  AccountView,
  ActiveBillerView,
  AuditActor,
  AuditEvent,
  AuthenticatedActor,
  BalanceSnapshot,
  CatalogBillerView,
  Id,
  LedgerEntryView,
  PromotionView,
  RuntimeConfigEntryView,
  SupportPaymentHistoryView,
} from './views';

export interface AccountQueryPort {
  findById(id: Id, manager?: EntityManager): Promise<AccountView | null>;
  findByMobile(mobile: string, manager?: EntityManager): Promise<AccountView | null>;
}

export interface AccountStatusPort {
  assertCanMoveMoney(accountId: Id, manager?: EntityManager): Promise<AccountView>;
  block(
    actor: AuthenticatedActor,
    accountId: Id,
    reason: string,
    until?: Date,
    status?: AccountStatus,
    manager?: EntityManager,
  ): Promise<AccountView>;
  unblock(
    actor: AuthenticatedActor,
    accountId: Id,
    reason?: string,
    manager?: EntityManager,
  ): Promise<AccountView>;
}

export interface PostTopUpInput {
  walletId: Id;
  amount: Money;
  reference: string;
  idempotencyKey: string;
  direction?: 'CREDIT' | 'DEBIT';
  actor: AuditActor;
  triggerSource?: string;
  reason?: string;
}

export interface HoldInput {
  walletId: Id;
  amount: Money;
  reference: string;
  idempotencyKey: string;
  actor: AuditActor;
  triggerSource?: string;
  reason?: string;
}

export interface ReleaseInput {
  walletId: Id;
  amount: Money;
  reference: string;
  idempotencyKey: string;
  actor: AuditActor;
  triggerSource?: string;
  reason?: string;
}

export interface CaptureInput {
  walletId: Id;
  amount: Money;
  reference: string;
  idempotencyKey: string;
  actor: AuditActor;
  triggerSource?: string;
  reason?: string;
}

export interface CommissionInput {
  walletId: Id;
  amount: Money;
  reference: string;
  idempotencyKey: string;
  actor: AuditActor;
  triggerSource?: string;
  reason?: string;
}

export interface WalletLedgerPort {
  postTopUp(input: PostTopUpInput, manager?: EntityManager): Promise<LedgerEntryView[]>;
  hold(input: HoldInput, manager?: EntityManager): Promise<LedgerEntryView[]>;
  release(input: ReleaseInput, manager?: EntityManager): Promise<LedgerEntryView[]>;
  capture(input: CaptureInput, manager?: EntityManager): Promise<LedgerEntryView[]>;
  creditCommission(input: CommissionInput, manager?: EntityManager): Promise<LedgerEntryView[]>;
  getBalances(walletId: Id, manager?: EntityManager): Promise<BalanceSnapshot>;
  listEntries(
    walletId: Id,
    opts: { limit: number; offset: number },
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]>;
  listByReference(reference: string, manager?: EntityManager): Promise<LedgerEntryView[]>;
  getTopUpTotal(walletId: Id, fromUtc: Date, toUtc: Date, manager?: EntityManager): Promise<Money>;
}

export interface AuditWriter {
  write(event: AuditEvent, manager?: EntityManager): Promise<void>;
}

export interface DeniedAccessAuditor {
  record(event: AuditEvent): Promise<void>;
}

export interface AccountLimits {
  dailyPayment: Money;
  dailyTopUp: Money;
  singlePaymentMin: Money;
  singlePaymentMax: Money;
}

export interface LimitsConfigPort {
  getLimits(level: VerificationLevel): Promise<AccountLimits>;
}

export interface PaymentStatusPort {
  getStatus(paymentReference: string): Promise<string | null>;
}

export type IdempotencyReservation =
  | { state: 'NEW'; id: Id }
  | { state: 'REPLAY'; responseCode: number; responseBody: string }
  | { state: 'IN_FLIGHT' }
  | { state: 'MISMATCH' };

export interface IdempotencyPort {
  reserve(input: {
    actorId: Id;
    endpoint: string;
    key: string;
    requestHash: string;
  }): Promise<IdempotencyReservation>;
  complete(id: Id, responseCode: number, responseBody: string): Promise<void>;
  release(id: Id): Promise<void>;
}

export interface ClockPort {
  now(): Date;
}

export interface TransactionRunner {
  run<T>(
    work: (manager: EntityManager) => Promise<T>,
    options?: { retries?: number },
  ): Promise<T>;
}

export interface CatalogQueryPort {
  listActiveCatalog(manager?: EntityManager): Promise<CatalogBillerView[]>;
  findActiveBillerByCode(code: string, manager?: EntityManager): Promise<ActiveBillerView | null>;
  isPromotionActive(billerId: Id, at: Date, manager?: EntityManager): Promise<boolean>;
}

export interface RuntimeConfigPort {
  getMoney(key: string): Promise<Money>;
  getLimits(level: VerificationLevel): Promise<AccountLimits>;
  getSinglePaymentLimits(): Promise<{ min: Money; max: Money }>;
  getFeeConfig(serviceKind: BillerServiceKind): Promise<Record<string, string>>;
  listRuntimeEditable(): Promise<RuntimeConfigEntryView[]>;
}

export interface SupportPaymentReadPort {
  findByReference(reference: string): Promise<SupportPaymentHistoryView | null>;
}

export interface PromotionQueryPort {
  findById(id: Id, manager?: EntityManager): Promise<PromotionView | null>;
}
