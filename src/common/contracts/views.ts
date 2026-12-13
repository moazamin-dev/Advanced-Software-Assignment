import { Money } from '../money/money';
import {
  AccountStatus,
  ActorType,
  LedgerBucket,
  LedgerEntryType,
  Role,
  VerificationLevel,
} from './enums';

export type Id = string;

export interface AccountView {
  id: Id;
  mobile: string;
  fullName: string;
  role: Role;
  verificationLevel: VerificationLevel;
  status: AccountStatus;
  blockedUntil: Date | null;
  blockReason: string | null;
  createdAt: Date;
}

export interface WalletView {
  id: Id;
  accountId: Id;
  currency: 'EGP';
  createdAt: Date;
}

export interface BalanceSnapshot {
  available: Money;
  held: Money;
  currency: 'EGP';
}

export interface WalletBalanceView {
  walletId: Id;
  currency: 'EGP';
  available: string;
  held: string;
}

export interface LedgerEntryView {
  id: Id;
  walletId: Id;
  type: LedgerEntryType;
  bucket: LedgerBucket;
  amount: string;
  direction: 'CREDIT' | 'DEBIT';
  currency: 'EGP';
  reference: string;
  createdAt: Date;
}

export interface AuditEventView {
  id: Id;
  actorId: Id | null;
  actorType: ActorType;
  action: string;
  targetTable: string;
  targetId: string;
  reference: string | null;
  triggerSource: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  createdAt: Date;
}

export interface AuditActor {
  id: Id | null;
  type: ActorType;
}

export interface AuditEvent {
  actor: AuditActor;
  action: string;
  targetTable: string;
  targetId: string;
  reference?: string | null;
  triggerSource?: string | null;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
}

export interface AuthenticatedActor {
  accountId: Id;
  role: Role;
  tokenId: string;
  tokenVersion: number;
}
