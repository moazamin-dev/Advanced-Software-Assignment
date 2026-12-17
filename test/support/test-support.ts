import type { EntityManager } from 'typeorm';
import {
  AccountStatus,
  ActorType,
  LedgerBucket,
  LedgerEntryType,
  Role,
  VerificationLevel,
} from '@app/common/contracts/enums';
import type {
  AccountLimits,
  ClockPort,
  DeniedAccessAuditor,
  LimitsConfigPort,
  PaymentStatusPort,
  TransactionRunner,
} from '@app/common/contracts/ports';
import type {
  AccountsRepository,
  AuditRepository,
  AuditSearchFilter,
  AuthRepository,
  CredentialRecord,
  IdempotencyRecord,
  IdempotencyRepository,
  LedgerRepository,
  NewAccount,
  NewLedgerEntry,
  OtpRecord,
  RefreshTokenRecord,
  WalletsRepository,
} from '@app/common/contracts/repositories';
import type {
  AccountView,
  AuditEvent,
  AuditEventView,
  AuthenticatedActor,
  Id,
  LedgerEntryView,
  WalletView,
} from '@app/common/contracts/views';
import { DomainError, DuplicateMobileError, ErrorCode } from '@app/common/errors/errors';
import { Money } from '@app/common/money/money';
import type { OtpDeliveryPort } from '@app/modules/auth/otp.service';

export class FixedClock implements ClockPort {
  private current: Date;

  constructor(iso = '2026-12-13T09:00:00.000Z') {
    this.current = new Date(iso);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(iso: string | Date): void {
    this.current = iso instanceof Date ? new Date(iso.getTime()) : new Date(iso);
  }

  advanceSeconds(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export class InMemoryAccountsRepository implements AccountsRepository {
  private seq = 1;
  rows: AccountView[] = [];

  async insert(input: NewAccount): Promise<AccountView> {
    if (this.rows.some((r) => r.mobile === input.mobile)) {
      throw new DuplicateMobileError();
    }
    const created: AccountView = {
      id: String(this.seq++),
      mobile: input.mobile,
      fullName: input.fullName,
      role: input.role,
      verificationLevel: input.verificationLevel,
      status: input.status,
      blockedUntil: null,
      blockReason: null,
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
    };
    this.rows.push(created);
    return { ...created };
  }

  async findById(id: Id): Promise<AccountView | null> {
    const found = this.rows.find((r) => r.id === id);
    return found ? { ...found } : null;
  }

  async findByMobile(mobile: string): Promise<AccountView | null> {
    const found = this.rows.find((r) => r.mobile === mobile);
    return found ? { ...found } : null;
  }

  async updateVerification(id: Id, level: VerificationLevel): Promise<AccountView> {
    const found = this.rows.find((r) => r.id === id);
    if (!found) {
      throw new Error(`Account ${id} not found`);
    }
    found.verificationLevel = level;
    return { ...found };
  }

  async updateStatus(
    id: Id,
    status: AccountStatus,
    block: { until: Date | null; reason: string | null },
  ): Promise<AccountView> {
    const found = this.rows.find((r) => r.id === id);
    if (!found) {
      throw new Error(`Account ${id} not found`);
    }
    found.status = status;
    found.blockedUntil = block.until;
    found.blockReason = block.reason;
    return { ...found };
  }

  snapshot(): AccountView[] {
    return this.rows.map((r) => ({
      ...r,
      blockedUntil: r.blockedUntil ? new Date(r.blockedUntil.getTime()) : null,
      createdAt: new Date(r.createdAt.getTime()),
    }));
  }

  restore(snap: AccountView[]): void {
    this.rows = snap;
  }
}

export class InMemoryWalletsRepository implements WalletsRepository {
  private seq = 1;
  rows: WalletView[] = [];

  async insert(input: { accountId: Id; currency: 'EGP' }): Promise<WalletView> {
    const created: WalletView = {
      id: String(this.seq++),
      accountId: input.accountId,
      currency: input.currency,
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
    };
    this.rows.push(created);
    return { ...created };
  }

  async findById(id: Id): Promise<WalletView | null> {
    const found = this.rows.find((r) => r.id === id);
    return found ? { ...found } : null;
  }

  async findByAccountId(accountId: Id): Promise<WalletView | null> {
    const found = this.rows.find((r) => r.accountId === accountId);
    return found ? { ...found } : null;
  }

  snapshot(): WalletView[] {
    return this.rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt.getTime()) }));
  }

  restore(snap: WalletView[]): void {
    this.rows = snap;
  }
}

export class InMemoryLedgerRepository implements LedgerRepository {
  private seq = 1;
  rows: (LedgerEntryView & { idempotencyKey: string })[] = [];

  constructor(private readonly clock: ClockPort = new FixedClock()) {}

  async insertMany(entries: NewLedgerEntry[]): Promise<LedgerEntryView[]> {
    const inserted: (LedgerEntryView & { idempotencyKey: string })[] = [];
    for (const entry of entries) {
      const dup = this.rows.some(
        (r) =>
          r.idempotencyKey === entry.idempotencyKey &&
          r.walletId === entry.walletId &&
          r.bucket === entry.bucket,
      );
      if (dup) {
        throw Object.assign(new Error('Duplicate ledger idempotency key'), { code: '23505' });
      }
      const amt = Money.from(entry.amount);
      const row: LedgerEntryView & { idempotencyKey: string } = {
        id: String(this.seq++),
        walletId: entry.walletId,
        type: entry.type,
        bucket: entry.bucket,
        amount: amt.toString(),
        direction: amt.isNegative() ? 'DEBIT' : 'CREDIT',
        currency: entry.currency,
        reference: entry.reference,
        idempotencyKey: entry.idempotencyKey,
        createdAt: this.clock.now(),
      };
      inserted.push(row);
    }
    this.rows.push(...inserted);
    return inserted.map((row) => this.toView(row));
  }

  async findByIdempotencyKey(key: string, walletId: Id): Promise<LedgerEntryView[]> {
    return this.rows
      .filter((r) => r.idempotencyKey === key && r.walletId === walletId)
      .map((row) => this.toView(row));
  }

  async listByWallet(walletId: Id, limit: number, offset: number): Promise<LedgerEntryView[]> {
    return this.rows
      .filter((r) => r.walletId === walletId)
      .sort((a, b) => {
        const dt = b.createdAt.getTime() - a.createdAt.getTime();
        return dt !== 0 ? dt : Number(b.id) - Number(a.id);
      })
      .slice(offset, offset + limit)
      .map((row) => this.toView(row));
  }

  async listByReference(reference: string): Promise<LedgerEntryView[]> {
    return this.rows
      .filter((r) => r.reference === reference)
      .map((row) => this.toView(row));
  }

  private toView(row: LedgerEntryView & { idempotencyKey: string }): LedgerEntryView {
    return {
      id: row.id,
      walletId: row.walletId,
      type: row.type,
      bucket: row.bucket,
      amount: row.amount,
      direction: row.direction,
      currency: row.currency,
      reference: row.reference,
      createdAt: new Date(row.createdAt.getTime()),
    };
  }

  async sumByBucket(walletId: Id): Promise<Record<LedgerBucket, string>> {
    let available = Money.zero();
    let held = Money.zero();
    for (const row of this.rows) {
      if (row.walletId !== walletId) {
        continue;
      }
      if (row.bucket === LedgerBucket.AVAILABLE) {
        available = available.add(Money.from(row.amount));
      } else {
        held = held.add(Money.from(row.amount));
      }
    }
    return {
      [LedgerBucket.AVAILABLE]: available.toString(),
      [LedgerBucket.HELD]: held.toString(),
    };
  }

  async sumTopUpsInRange(walletId: Id, fromUtc: Date, toUtc: Date): Promise<string> {
    let total = Money.zero();
    for (const row of this.rows) {
      if (
        row.walletId === walletId &&
        row.type === LedgerEntryType.TOP_UP &&
        Money.from(row.amount).gt(Money.zero()) &&
        row.createdAt.getTime() >= fromUtc.getTime() &&
        row.createdAt.getTime() < toUtc.getTime()
      ) {
        total = total.add(Money.from(row.amount));
      }
    }
    return total.toString();
  }

  snapshot() {
    return this.rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt.getTime()) }));
  }

  restore(snap: (LedgerEntryView & { idempotencyKey: string })[]): void {
    this.rows = snap;
  }
}

export class InMemoryAuditRepository implements AuditRepository {
  private seq = 1;
  rows: AuditEventView[] = [];
  failNextInsert = false;

  constructor(private readonly clock: ClockPort = new FixedClock()) {}

  async insert(event: AuditEvent): Promise<void> {
    if (this.failNextInsert) {
      this.failNextInsert = false;
      throw new Error('Simulated audit failure');
    }
    this.rows.push({
      id: String(this.seq++),
      actorId: event.actor.id,
      actorType: event.actor.type,
      action: event.action,
      targetTable: event.targetTable,
      targetId: event.targetId,
      reference: event.reference ?? null,
      triggerSource: event.triggerSource ?? null,
      reason: event.reason ?? null,
      before: event.before ?? null,
      after: event.after ?? null,
      createdAt: this.clock.now(),
    });
  }

  async search(
    filter: AuditSearchFilter,
    limit: number,
    offset: number,
  ): Promise<AuditEventView[]> {
    const filtered = this.rows.filter((r) => {
      if (filter.reference !== undefined && r.reference !== filter.reference) return false;
      if (filter.actorId !== undefined && r.actorId !== filter.actorId) return false;
      if (filter.actorType !== undefined && r.actorType !== filter.actorType) return false;
      if (filter.action !== undefined && r.action !== filter.action) return false;
      if (filter.targetTable !== undefined && r.targetTable !== filter.targetTable) return false;
      if (filter.targetId !== undefined && r.targetId !== filter.targetId) return false;
      if (filter.triggerSource !== undefined && r.triggerSource !== filter.triggerSource)
        return false;
      if (filter.from !== undefined && r.createdAt.getTime() < filter.from.getTime()) return false;
      if (filter.to !== undefined && r.createdAt.getTime() > filter.to.getTime()) return false;
      return true;
    });

    const mult = filter.order === 'desc' ? -1 : 1;
    filtered.sort((a, b) => {
      const dt = a.createdAt.getTime() - b.createdAt.getTime();
      return (dt !== 0 ? dt : Number(a.id) - Number(b.id)) * mult;
    });

    return filtered.slice(offset, offset + limit).map((r) => ({ ...r }));
  }

  snapshot(): AuditEventView[] {
    return this.rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt.getTime()) }));
  }

  restore(snap: AuditEventView[]): void {
    this.rows = snap;
  }
}

export class InMemoryAuthRepository implements AuthRepository {
  private tokenSeq = 1;
  private otpSeq = 1;
  credentials: CredentialRecord[] = [];
  refreshTokens: RefreshTokenRecord[] = [];
  otps: OtpRecord[] = [];

  constructor(private readonly clock: ClockPort = new FixedClock()) {}

  async findCredentialByAccountId(accountId: Id): Promise<CredentialRecord | null> {
    const found = this.credentials.find((c) => c.accountId === accountId);
    return found ? { ...found } : null;
  }

  async insertCredential(input: {
    accountId: Id;
    passwordHash: string;
    hashAlgorithm: string;
    passwordUpdatedAt: Date;
  }): Promise<void> {
    this.credentials.push({
      accountId: input.accountId,
      passwordHash: input.passwordHash,
      hashAlgorithm: input.hashAlgorithm,
      passwordUpdatedAt: input.passwordUpdatedAt,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      tokenVersion: 0,
    });
  }

  async updateLoginState(
    accountId: Id,
    state: { failedLoginAttempts: number; lockedUntil: Date | null; lastLoginAt: Date | null },
  ): Promise<void> {
    const found = this.credentials.find((c) => c.accountId === accountId);
    if (found) {
      found.failedLoginAttempts = state.failedLoginAttempts;
      found.lockedUntil = state.lockedUntil;
      found.lastLoginAt = state.lastLoginAt;
    }
  }

  async updatePasswordHash(accountId: Id, hash: string, algorithm: string): Promise<void> {
    const found = this.credentials.find((c) => c.accountId === accountId);
    if (found) {
      found.passwordHash = hash;
      found.hashAlgorithm = algorithm;
      found.passwordUpdatedAt = this.clock.now();
    }
  }

  async getTokenVersion(accountId: Id): Promise<number | null> {
    const found = this.credentials.find((c) => c.accountId === accountId);
    return found ? found.tokenVersion : null;
  }

  async bumpTokenVersion(accountId: Id): Promise<number> {
    const found = this.credentials.find((c) => c.accountId === accountId);
    if (!found) {
      throw new Error(`Credential not found for ${accountId}`);
    }
    found.tokenVersion += 1;
    return found.tokenVersion;
  }

  async insertRefreshToken(input: {
    accountId: Id;
    familyId: string;
    tokenHash: string;
    issuedAt: Date;
    expiresAt: Date;
  }): Promise<Id> {
    const id = String(this.tokenSeq++);
    this.refreshTokens.push({
      id,
      accountId: input.accountId,
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      issuedAt: input.issuedAt,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedById: null,
    });
    return id;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const found = this.refreshTokens.find((t) => t.tokenHash === tokenHash);
    return found ? { ...found } : null;
  }

  async revokeRefreshToken(id: Id, replacedById?: Id): Promise<void> {
    const found = this.refreshTokens.find((t) => t.id === id);
    if (found) {
      found.revokedAt = this.clock.now();
      if (replacedById !== undefined) {
        found.replacedById = replacedById;
      }
    }
  }

  async revokeFamily(familyId: string): Promise<void> {
    for (const token of this.refreshTokens) {
      if (token.familyId === familyId && token.revokedAt === null) {
        token.revokedAt = this.clock.now();
      }
    }
  }

  async revokeAllForAccount(accountId: Id): Promise<void> {
    for (const token of this.refreshTokens) {
      if (token.accountId === accountId && token.revokedAt === null) {
        token.revokedAt = this.clock.now();
      }
    }
  }

  async insertOtp(input: {
    mobile: string;
    purpose: string;
    codeHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<Id> {
    const id = String(this.otpSeq++);
    this.otps.push({
      id,
      mobile: input.mobile,
      purpose: input.purpose,
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
      attemptCount: 0,
      consumedAt: null,
      createdAt: this.clock.now(),
    });
    return id;
  }

  async findActiveOtp(mobile: string, purpose: string): Promise<OtpRecord | null> {
    const matches = this.otps
      .filter((o) => o.mobile === mobile && o.purpose === purpose && o.consumedAt === null)
      .sort((a, b) => Number(b.id) - Number(a.id));
    return matches[0] ? { ...matches[0] } : null;
  }

  async incrementOtpAttempts(id: Id): Promise<number> {
    const found = this.otps.find((o) => o.id === id);
    if (!found) {
      throw new Error(`OTP ${id} not found`);
    }
    found.attemptCount += 1;
    return found.attemptCount;
  }

  async consumeOtp(id: Id, consumedAt: Date): Promise<boolean> {
    const found = this.otps.find((o) => o.id === id && o.consumedAt === null);
    if (!found) {
      return false;
    }
    found.consumedAt = consumedAt;
    return true;
  }

  async invalidateOtps(mobile: string, purpose: string): Promise<void> {
    for (const otp of this.otps) {
      if (otp.mobile === mobile && otp.purpose === purpose && otp.consumedAt === null) {
        otp.consumedAt = this.clock.now();
      }
    }
  }

  snapshot() {
    return {
      credentials: this.credentials.map((c) => ({ ...c })),
      refreshTokens: this.refreshTokens.map((t) => ({ ...t })),
      otps: this.otps.map((o) => ({ ...o })),
    };
  }

  restore(snap: {
    credentials: CredentialRecord[];
    refreshTokens: RefreshTokenRecord[];
    otps: OtpRecord[];
  }): void {
    this.credentials = snap.credentials;
    this.refreshTokens = snap.refreshTokens;
    this.otps = snap.otps;
  }
}

export class InMemoryIdempotencyRepository implements IdempotencyRepository {
  private seq = 1;
  rows: (IdempotencyRecord & { actorId: Id; endpoint: string; key: string })[] = [];

  async insert(input: {
    actorId: Id;
    endpoint: string;
    key: string;
    requestHash: string;
    expiresAt: Date;
  }): Promise<Id> {
    const exists = this.rows.some(
      (r) => r.actorId === input.actorId && r.endpoint === input.endpoint && r.key === input.key,
    );
    if (exists) {
      throw Object.assign(new Error('Duplicate idempotency key'), { code: '23505' });
    }
    const id = String(this.seq++);
    this.rows.push({
      id,
      actorId: input.actorId,
      endpoint: input.endpoint,
      key: input.key,
      requestHash: input.requestHash,
      status: 'IN_PROGRESS',
      responseCode: null,
      responseBody: null,
      expiresAt: input.expiresAt,
    });
    return id;
  }

  async find(actorId: Id, endpoint: string, key: string): Promise<IdempotencyRecord | null> {
    const found = this.rows.find(
      (r) => r.actorId === actorId && r.endpoint === endpoint && r.key === key,
    );
    if (!found) {
      return null;
    }
    return {
      id: found.id,
      requestHash: found.requestHash,
      status: found.status,
      responseCode: found.responseCode,
      responseBody: found.responseBody,
      expiresAt: found.expiresAt,
    };
  }

  async complete(id: Id, responseCode: number, responseBody: string): Promise<void> {
    const found = this.rows.find((r) => r.id === id);
    if (found) {
      found.status = 'COMPLETED';
      found.responseCode = responseCode;
      found.responseBody = responseBody;
    }
  }

  async delete(id: Id): Promise<void> {
    this.rows = this.rows.filter((r) => r.id !== id);
  }

  async deleteExpired(before: Date): Promise<number> {
    const initial = this.rows.length;
    this.rows = this.rows.filter((r) => r.expiresAt.getTime() >= before.getTime());
    return initial - this.rows.length;
  }
}

export class FakeTransactionRunner implements TransactionRunner {
  private readonly snapshots: { snapshot: () => unknown; restore: (s: any) => void }[] = [];

  constructor(
    ...stores: { snapshot: () => unknown; restore: (s: any) => void }[]
  ) {
    this.snapshots.push(...stores);
  }

  async run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const saved = this.snapshots.map((store) => store.snapshot());
    try {
      return await work({} as EntityManager);
    } catch (error) {
      this.snapshots.forEach((store, idx) => store.restore(saved[idx]));
      throw error;
    }
  }
}

export class FakeLimitsConfigPort implements LimitsConfigPort {
  async getLimits(level: VerificationLevel): Promise<AccountLimits> {
    if (level === VerificationLevel.VERIFIED) {
      return {
        dailyPayment: Money.from('30000.00'),
        dailyTopUp: Money.from('100000.00'),
        singlePaymentMin: Money.from('5.00'),
        singlePaymentMax: Money.from('10000.00'),
      };
    }
    return {
      dailyPayment: Money.from('5000.00'),
      dailyTopUp: Money.from('30000.00'),
      singlePaymentMin: Money.from('5.00'),
      singlePaymentMax: Money.from('10000.00'),
    };
  }
}

export class FakePaymentStatusPort implements PaymentStatusPort {
  async getStatus(): Promise<string | null> {
    return null;
  }
}

export class FakeOtpDelivery implements OtpDeliveryPort {
  sent: { mobile: string; code: string; purpose: string }[] = [];

  async send(mobile: string, code: string, purpose: string): Promise<void> {
    this.sent.push({ mobile, code, purpose });
  }
}

export class FakeDeniedAccessAuditor implements DeniedAccessAuditor {
  events: AuditEvent[] = [];
  shouldFail = false;

  async record(event: AuditEvent): Promise<void> {
    if (this.shouldFail) {
      throw new Error('Denied auditor failed');
    }
    this.events.push(event);
  }
}

export function anAccount(overrides: Partial<AccountView> = {}): AccountView {
  return {
    id: '1',
    mobile: '01012345678',
    fullName: 'Sara Ahmed',
    role: Role.CUSTOMER,
    verificationLevel: VerificationLevel.BASIC,
    status: AccountStatus.ACTIVE,
    blockedUntil: null,
    blockReason: null,
    createdAt: new Date('2026-12-13T09:00:00.000Z'),
    ...overrides,
  };
}

export function aWallet(overrides: Partial<WalletView> = {}): WalletView {
  return {
    id: '1',
    accountId: '1',
    currency: 'EGP',
    createdAt: new Date('2026-12-13T09:00:00.000Z'),
    ...overrides,
  };
}

export function aLedgerEntry(overrides: Partial<NewLedgerEntry> = {}): NewLedgerEntry {
  return {
    walletId: '1',
    type: LedgerEntryType.TOP_UP,
    bucket: LedgerBucket.AVAILABLE,
    amount: '100.00',
    currency: 'EGP',
    reference: 'topup:ref1',
    idempotencyKey: 'idem-1',
    ...overrides,
  };
}

export function anAuthActor(overrides: Partial<AuthenticatedActor> = {}): AuthenticatedActor {
  return {
    accountId: '1',
    role: Role.CUSTOMER,
    tokenId: 'jti-1',
    tokenVersion: 0,
    ...overrides,
  };
}

export async function expectDomainError(
  fn: () => Promise<unknown>,
  code: ErrorCode,
  status: number,
): Promise<DomainError> {
  try {
    await fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    const domain = error as DomainError;
    expect(domain.code).toBe(code);
    expect(domain.httpStatus).toBe(status);
    return domain;
  }
  throw new Error(`Expected DomainError(${code}, ${status}) but resolved`);
}

export function actorTypeForRole(role: Role): ActorType {
  switch (role) {
    case Role.CUSTOMER:
      return ActorType.CUSTOMER;
    case Role.AGENT:
      return ActorType.AGENT;
    case Role.ADMIN:
      return ActorType.ADMIN;
    default:
      return ActorType.SYSTEM;
  }
}
