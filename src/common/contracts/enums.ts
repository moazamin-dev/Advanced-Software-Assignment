export enum Role {
  CUSTOMER = 'CUSTOMER',
  AGENT = 'AGENT',
  ADMIN = 'ADMIN',
  SUPPORT = 'SUPPORT',
  FINANCE_ANALYST = 'FINANCE_ANALYST',
  AUDITOR = 'AUDITOR',
}

export enum VerificationLevel {
  BASIC = 'BASIC',
  VERIFIED = 'VERIFIED',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  BLOCKED = 'BLOCKED',
  VELOCITY_BLOCKED = 'VELOCITY_BLOCKED',
}

export enum LedgerEntryType {
  TOP_UP = 'TOP_UP',
  HOLD = 'HOLD',
  RELEASE = 'RELEASE',
  CAPTURE = 'CAPTURE',
  COMMISSION = 'COMMISSION',
}

export enum LedgerBucket {
  AVAILABLE = 'AVAILABLE',
  HELD = 'HELD',
}

export enum ActorType {
  CUSTOMER = 'CUSTOMER',
  AGENT = 'AGENT',
  ADMIN = 'ADMIN',
  SUPPORT = 'SUPPORT',
  FINANCE_ANALYST = 'FINANCE_ANALYST',
  AUDITOR = 'AUDITOR',
  SYSTEM = 'SYSTEM',
}

export const AuditAction = {
  accountRegistered: 'account.registered',
  accountVerified: 'account.verified',
  accountBlocked: 'account.blocked',
  accountUnblocked: 'account.unblocked',
  loginSucceeded: 'auth.login_succeeded',
  loginFailed: 'auth.login_failed',
  adminBootstrap: 'admin.bootstrap',
  accessDenied: 'access.denied',
  ledgerTopUp: 'ledger.top_up',
  ledgerHold: 'ledger.hold',
  ledgerRelease: 'ledger.release',
  ledgerCapture: 'ledger.capture',
  ledgerCommission: 'ledger.commission',
} as const;
