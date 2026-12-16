import { Money } from '../money/money';
import {
  AccountStatus,
  ActorType,
  BillerServiceKind,
  BillerType,
  FeeStrategyType,
  InputFieldDataType,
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

export interface BillerInputFieldView {
  id: Id;
  serviceId: Id;
  name: string;
  label: string;
  dataType: InputFieldDataType;
  required: boolean;
  validationRegex: string | null;
  displayOrder: number;
}

export interface BillerServiceView {
  id: Id;
  billerId: Id;
  code: string;
  name: string;
  serviceKind: BillerServiceKind;
  isActive: boolean;
  inputFields: BillerInputFieldView[];
}

export interface BillerView {
  id: Id;
  code: string;
  name: string;
  billerType: BillerType;
  feeStrategyType: FeeStrategyType;
  feeConfig: Record<string, unknown> | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  services: BillerServiceView[];
}

export interface CatalogBillerView {
  code: string;
  name: string;
  billerType: BillerType;
  services: Array<{
    code: string;
    name: string;
    serviceKind: BillerServiceKind;
    inputFields: Array<{
      name: string;
      label: string;
      dataType: InputFieldDataType;
      required: boolean;
      validationRegex: string | null;
      displayOrder: number;
    }>;
  }>;
}

export interface ActiveBillerView {
  id: Id;
  code: string;
  name: string;
  billerType: BillerType;
  feeStrategyType: FeeStrategyType;
  feeConfig: Record<string, unknown> | null;
  isActive: boolean;
}

export interface PromotionView {
  id: Id;
  billerId: Id;
  billerCode?: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  createdBy: Id;
  createdAt: Date;
}

export interface RuntimeConfigEntryView {
  key: string;
  value: string;
  isRuntimeEditable: boolean;
  updatedBy: Id | null;
  updatedAt: Date;
}

export interface SupportPaymentHistoryView {
  payment: Record<string, unknown>;
  transitions: Array<Record<string, unknown>>;
  ledgerEntries: LedgerEntryView[];
  callbacks: Array<Record<string, unknown>>;
  requeryAttempts: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  settlementReferences: Array<Record<string, unknown>>;
}

export interface DailyTotalsBillerRow {
  billerId: Id | null;
  billerCode: string;
  billerName: string;
  completedCount: number;
  completedPrincipal: string;
  grossFees: string;
  commissionsPaid: string;
  netFees: string;
  failedCount: number;
  rejectedCount: number;
  unknownCount: number;
}

export interface DailyTotalsReportView {
  date: string;
  timezone: 'Africa/Cairo';
  billers: DailyTotalsBillerRow[];
  totals: Omit<DailyTotalsBillerRow, 'billerId' | 'billerCode' | 'billerName'>;
}
