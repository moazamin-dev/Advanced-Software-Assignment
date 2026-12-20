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

export enum BillerType {
  LIVE = 'LIVE',
  BATCH = 'BATCH',
}

export enum FeeStrategyType {
  FIXED = 'FIXED',
  PERCENT_MIN = 'PERCENT_MIN',
  TIERED = 'TIERED',
}

export enum BillerServiceKind {
  ELECTRICITY = 'ELECTRICITY',
  WATER = 'WATER',
  MOBILE_TOPUP = 'MOBILE_TOPUP',
  INTERNET = 'INTERNET',
}

export enum InputFieldDataType {
  TEXT = 'TEXT',
  NUMBER = 'NUMBER',
  PHONE_EG = 'PHONE_EG',
  METER_NUMBER = 'METER_NUMBER',
  ACCOUNT_NUMBER = 'ACCOUNT_NUMBER',
}

export const AuditAction = {
  accountRegistered: 'account.registered',
  accountVerified: 'account.verified',
  accountVerificationRequested: 'account.verification_requested',
  accountVerificationApproved: 'account.verification_approved',
  accountVerificationDeclined: 'account.verification_declined',
  accountProvisionedByAdmin: 'account.provisioned_by_admin',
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
  billerCreated: 'biller.created',
  billerUpdated: 'biller.updated',
  billerDisabled: 'biller.disabled',
  billerServiceCreated: 'biller_service.created',
  billerServiceUpdated: 'biller_service.updated',
  billerServiceDisabled: 'biller_service.disabled',
  billerFieldsReplaced: 'biller_input_fields.replaced',
  promotionCreated: 'promotion.created',
  promotionUpdated: 'promotion.updated',
  promotionDisabled: 'promotion.disabled',
  configUpdated: 'config.updated',
  configUpdateDenied: 'config.update_denied',
  supportPaymentViewed: 'support.payment_viewed',
} as const;
