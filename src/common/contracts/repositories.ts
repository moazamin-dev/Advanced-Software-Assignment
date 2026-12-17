import type { EntityManager } from 'typeorm';
import {
  AccountStatus,
  ActorType,
  LedgerBucket,
  LedgerEntryType,
  Role,
  VerificationLevel,
} from './enums';
import {
  AccountView,
  AuditEvent,
  AuditEventView,
  Id,
  LedgerEntryView,
  WalletView,
} from './views';

export interface NewAccount {
  mobile: string;
  fullName: string;
  role: Role;
  verificationLevel: VerificationLevel;
  status: AccountStatus;
}

export interface AccountsRepository {
  insert(input: NewAccount, manager?: EntityManager): Promise<AccountView>;
  findById(id: Id, manager?: EntityManager): Promise<AccountView | null>;
  findByMobile(mobile: string, manager?: EntityManager): Promise<AccountView | null>;
  updateVerification(
    id: Id,
    level: VerificationLevel,
    manager?: EntityManager,
  ): Promise<AccountView>;
  updateStatus(
    id: Id,
    status: AccountStatus,
    block: { until: Date | null; reason: string | null },
    manager?: EntityManager,
  ): Promise<AccountView>;
}

export interface WalletsRepository {
  insert(input: { accountId: Id; currency: 'EGP' }, manager?: EntityManager): Promise<WalletView>;
  findById(id: Id, manager?: EntityManager): Promise<WalletView | null>;
  findByAccountId(accountId: Id, manager?: EntityManager): Promise<WalletView | null>;
}

export interface NewLedgerEntry {
  walletId: Id;
  type: LedgerEntryType;
  bucket: LedgerBucket;
  amount: string;
  currency: 'EGP';
  reference: string;
  idempotencyKey: string;
}

export interface LedgerRepository {
  insertMany(entries: NewLedgerEntry[], manager: EntityManager): Promise<LedgerEntryView[]>;
  findByIdempotencyKey(
    key: string,
    walletId: Id,
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]>;
  listByWallet(
    walletId: Id,
    limit: number,
    offset: number,
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]>;
  listByReference(reference: string, manager?: EntityManager): Promise<LedgerEntryView[]>;
  sumByBucket(walletId: Id, manager?: EntityManager): Promise<Record<LedgerBucket, string>>;
  sumTopUpsInRange(
    walletId: Id,
    fromUtc: Date,
    toUtc: Date,
    manager?: EntityManager,
  ): Promise<string>;
}

export interface AuditSearchFilter {
  reference?: string;
  actorId?: Id;
  actorType?: ActorType;
  action?: string;
  targetTable?: string;
  targetId?: string;
  triggerSource?: string;
  from?: Date;
  to?: Date;
  order?: 'asc' | 'desc';
}

export interface AuditRepository {
  insert(event: AuditEvent, manager?: EntityManager): Promise<void>;
  search(
    filter: AuditSearchFilter,
    limit: number,
    offset: number,
  ): Promise<AuditEventView[]>;
}

export interface CredentialRecord {
  accountId: Id;
  passwordHash: string;
  hashAlgorithm: string;
  passwordUpdatedAt: Date;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  tokenVersion: number;
}

export interface RefreshTokenRecord {
  id: Id;
  accountId: Id;
  familyId: string;
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: Id | null;
}

export interface OtpRecord {
  id: Id;
  mobile: string;
  purpose: string;
  codeHash: string;
  expiresAt: Date;
  attemptCount: number;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface AuthRepository {
  findCredentialByAccountId(
    accountId: Id,
    manager?: EntityManager,
  ): Promise<CredentialRecord | null>;
  insertCredential(
    input: {
      accountId: Id;
      passwordHash: string;
      hashAlgorithm: string;
      passwordUpdatedAt: Date;
    },
    manager?: EntityManager,
  ): Promise<void>;
  updateLoginState(
    accountId: Id,
    state: {
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      lastLoginAt: Date | null;
    },
    manager?: EntityManager,
  ): Promise<void>;
  updatePasswordHash(
    accountId: Id,
    hash: string,
    algorithm: string,
    manager?: EntityManager,
  ): Promise<void>;
  getTokenVersion(accountId: Id, manager?: EntityManager): Promise<number | null>;
  bumpTokenVersion(accountId: Id, manager?: EntityManager): Promise<number>;

  insertRefreshToken(
    input: {
      accountId: Id;
      familyId: string;
      tokenHash: string;
      issuedAt: Date;
      expiresAt: Date;
    },
    manager?: EntityManager,
  ): Promise<Id>;
  findRefreshTokenByHash(
    tokenHash: string,
    manager?: EntityManager,
  ): Promise<RefreshTokenRecord | null>;
  revokeRefreshToken(id: Id, replacedById?: Id, manager?: EntityManager): Promise<void>;
  revokeFamily(familyId: string, manager?: EntityManager): Promise<void>;
  revokeAllForAccount(accountId: Id, manager?: EntityManager): Promise<void>;

  insertOtp(
    input: {
      mobile: string;
      purpose: string;
      codeHash: string;
      expiresAt: Date;
      maxAttempts: number;
    },
    manager?: EntityManager,
  ): Promise<Id>;
  findActiveOtp(
    mobile: string,
    purpose: string,
    manager?: EntityManager,
  ): Promise<OtpRecord | null>;
  incrementOtpAttempts(id: Id, manager?: EntityManager): Promise<number>;
  consumeOtp(id: Id, consumedAt: Date, manager?: EntityManager): Promise<boolean>;
  invalidateOtps(mobile: string, purpose: string, manager?: EntityManager): Promise<void>;
}

export interface IdempotencyRecord {
  id: Id;
  requestHash: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  responseCode: number | null;
  responseBody: string | null;
  expiresAt: Date;
}

export interface IdempotencyRepository {
  insert(input: {
    actorId: Id;
    endpoint: string;
    key: string;
    requestHash: string;
    expiresAt: Date;
  }): Promise<Id>;
  find(actorId: Id, endpoint: string, key: string): Promise<IdempotencyRecord | null>;
  complete(id: Id, responseCode: number, responseBody: string): Promise<void>;
  delete(id: Id): Promise<void>;
  deleteExpired(before: Date): Promise<number>;
}
