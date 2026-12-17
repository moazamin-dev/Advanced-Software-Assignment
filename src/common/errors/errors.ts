import { HttpException, HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

export enum ErrorCode {
  VALIDATION_FAILED = 'VALIDATION_FAILED',
  UNAUTHENTICATED = 'UNAUTHENTICATED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  ACCOUNT_NOT_FOUND = 'ACCOUNT_NOT_FOUND',
  INVALID_ROLE = 'INVALID_ROLE',
  DUPLICATE_MOBILE = 'DUPLICATE_MOBILE',
  INVALID_CREDENTIALS = 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED = 'ACCOUNT_LOCKED',
  OTP_INVALID = 'OTP_INVALID',
  OTP_EXPIRED = 'OTP_EXPIRED',
  OTP_ATTEMPTS_EXCEEDED = 'OTP_ATTEMPTS_EXCEEDED',
  OTP_RESEND_TOO_SOON = 'OTP_RESEND_TOO_SOON',
  REFRESH_TOKEN_INVALID = 'REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_REUSE = 'REFRESH_TOKEN_REUSE',
  ACCOUNT_BLOCKED = 'ACCOUNT_BLOCKED',
  VELOCITY_BLOCKED = 'VELOCITY_BLOCKED',
  INVALID_VERIFICATION_TRANSITION = 'INVALID_VERIFICATION_TRANSITION',
  WALLET_NOT_FOUND = 'WALLET_NOT_FOUND',
  WALLET_NOT_OWNED = 'WALLET_NOT_OWNED',
  INVALID_CARD = 'INVALID_CARD',
  AGENT_CASH_NOT_ALLOWED = 'AGENT_CASH_NOT_ALLOWED',
  INSUFFICIENT_AGENT_FUNDS = 'INSUFFICIENT_AGENT_FUNDS',
  DAILY_TOPUP_LIMIT_EXCEEDED = 'DAILY_TOPUP_LIMIT_EXCEEDED',
  INVALID_LEDGER_AMOUNT = 'INVALID_LEDGER_AMOUNT',
  INSUFFICIENT_AVAILABLE_BALANCE = 'INSUFFICIENT_AVAILABLE_BALANCE',
  INSUFFICIENT_HELD_BALANCE = 'INSUFFICIENT_HELD_BALANCE',
  DUPLICATE_LEDGER_POSTING = 'DUPLICATE_LEDGER_POSTING',
  LEDGER_IDEMPOTENCY_MISMATCH = 'LEDGER_IDEMPOTENCY_MISMATCH',
  IDEMPOTENCY_KEY_REQUIRED = 'IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_KEY_MISMATCH = 'IDEMPOTENCY_KEY_MISMATCH',
  IDEMPOTENCY_IN_FLIGHT = 'IDEMPOTENCY_IN_FLIGHT',
  BILLER_NOT_FOUND = 'BILLER_NOT_FOUND',
  BILLER_SERVICE_NOT_FOUND = 'BILLER_SERVICE_NOT_FOUND',
  BILLER_INACTIVE = 'BILLER_INACTIVE',
  PROMOTION_NOT_FOUND = 'PROMOTION_NOT_FOUND',
  PROMOTION_OVERLAP = 'PROMOTION_OVERLAP',
  INVALID_PROMOTION_WINDOW = 'INVALID_PROMOTION_WINDOW',
  CONFIG_KEY_NOT_FOUND = 'CONFIG_KEY_NOT_FOUND',
  CONFIG_NOT_EDITABLE = 'CONFIG_NOT_EDITABLE',
  INVALID_CONFIG_VALUE = 'INVALID_CONFIG_VALUE',
  PAYMENT_REFERENCE_NOT_FOUND = 'PAYMENT_REFERENCE_NOT_FOUND',
  PAYMENT_REFERENCE_AMBIGUOUS = 'PAYMENT_REFERENCE_AMBIGUOUS',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly httpStatus: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(ErrorCode.VALIDATION_FAILED, message, HttpStatus.BAD_REQUEST, details);
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(message = 'Authentication required') {
    super(ErrorCode.UNAUTHENTICATED, message, HttpStatus.UNAUTHORIZED);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'Access denied') {
    super(ErrorCode.FORBIDDEN, message, HttpStatus.FORBIDDEN);
  }
}

export class ConflictError extends DomainError {
  constructor(message = 'Conflict', details?: unknown) {
    super(ErrorCode.CONFLICT, message, HttpStatus.CONFLICT, details);
  }
}

export class AccountNotFoundError extends DomainError {
  constructor(message = 'Account not found') {
    super(ErrorCode.ACCOUNT_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class InvalidRoleError extends DomainError {
  constructor(message = 'Invalid account role for operation') {
    super(ErrorCode.INVALID_ROLE, message, HttpStatus.BAD_REQUEST);
  }
}

export class DuplicateMobileError extends DomainError {
  constructor(message = 'Mobile number is already registered') {
    super(ErrorCode.DUPLICATE_MOBILE, message, HttpStatus.CONFLICT);
  }
}

export class InvalidCredentialsError extends DomainError {
  constructor(message = 'Invalid mobile number or password') {
    super(ErrorCode.INVALID_CREDENTIALS, message, HttpStatus.UNAUTHORIZED);
  }
}

export class AccountLockedError extends DomainError {
  constructor(until?: Date) {
    super(
      ErrorCode.ACCOUNT_LOCKED,
      'Account is temporarily locked due to failed login attempts',
      HttpStatus.FORBIDDEN,
      until ? { lockedUntil: until.toISOString() } : undefined,
    );
  }
}

export class OtpInvalidError extends DomainError {
  constructor(message = 'Invalid verification code') {
    super(ErrorCode.OTP_INVALID, message, HttpStatus.BAD_REQUEST);
  }
}

export class OtpExpiredError extends DomainError {
  constructor(message = 'Verification code has expired') {
    super(ErrorCode.OTP_EXPIRED, message, HttpStatus.BAD_REQUEST);
  }
}

export class OtpAttemptsExceededError extends DomainError {
  constructor(message = 'Maximum OTP verification attempts exceeded') {
    super(ErrorCode.OTP_ATTEMPTS_EXCEEDED, message, HttpStatus.TOO_MANY_REQUESTS);
  }
}

export class OtpResendTooSoonError extends DomainError {
  constructor(retryAfterSeconds: number) {
    super(
      ErrorCode.OTP_RESEND_TOO_SOON,
      'Please wait before requesting another verification code',
      HttpStatus.TOO_MANY_REQUESTS,
      { retryAfterSeconds },
    );
  }
}

export class RefreshTokenInvalidError extends DomainError {
  constructor(message = 'Invalid or expired refresh token') {
    super(ErrorCode.REFRESH_TOKEN_INVALID, message, HttpStatus.UNAUTHORIZED);
  }
}

export class RefreshTokenReuseError extends DomainError {
  constructor(message = 'Refresh token reuse detected') {
    super(ErrorCode.REFRESH_TOKEN_REUSE, message, HttpStatus.UNAUTHORIZED);
  }
}

export class AccountBlockedError extends DomainError {
  constructor(reason?: string | null) {
    super(
      ErrorCode.ACCOUNT_BLOCKED,
      'Account is blocked',
      HttpStatus.FORBIDDEN,
      reason ? { reason } : undefined,
    );
  }
}

export class VelocityBlockedError extends DomainError {
  constructor(until: Date) {
    super(
      ErrorCode.VELOCITY_BLOCKED,
      'Account is temporarily blocked due to velocity limits',
      HttpStatus.FORBIDDEN,
      { blockedUntil: until.toISOString() },
    );
  }
}

export class InvalidVerificationTransitionError extends DomainError {
  constructor(message = 'Account cannot be upgraded in its current status') {
    super(ErrorCode.INVALID_VERIFICATION_TRANSITION, message, HttpStatus.CONFLICT);
  }
}

export class WalletNotFoundError extends DomainError {
  constructor(message = 'Wallet not found') {
    super(ErrorCode.WALLET_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class WalletNotOwnedError extends DomainError {
  constructor(message = 'Wallet is not owned by the authenticated actor') {
    super(ErrorCode.WALLET_NOT_OWNED, message, HttpStatus.FORBIDDEN);
  }
}

export class InvalidCardError extends DomainError {
  constructor(message = 'Invalid card number') {
    super(ErrorCode.INVALID_CARD, message, HttpStatus.BAD_REQUEST);
  }
}

export class AgentCashNotAllowedError extends DomainError {
  constructor(message = 'Only agents can perform agent-cash top-ups') {
    super(ErrorCode.AGENT_CASH_NOT_ALLOWED, message, HttpStatus.FORBIDDEN);
  }
}

export class InsufficientAgentFundsError extends DomainError {
  constructor(message = 'Insufficient agent wallet funds') {
    super(ErrorCode.INSUFFICIENT_AGENT_FUNDS, message, HttpStatus.CONFLICT);
  }
}

export class DailyTopUpLimitExceededError extends DomainError {
  constructor(limit: string, used: string) {
    super(ErrorCode.DAILY_TOPUP_LIMIT_EXCEEDED, 'Top-up limit exceeded', HttpStatus.CONFLICT, {
      limit,
      used,
    });
  }
}

export class InvalidLedgerAmountError extends DomainError {
  constructor(message = 'Ledger amount must be positive with at most 2 decimal places') {
    super(ErrorCode.INVALID_LEDGER_AMOUNT, message, HttpStatus.BAD_REQUEST);
  }
}

export class InsufficientAvailableBalanceError extends DomainError {
  constructor(message = 'Insufficient available balance') {
    super(ErrorCode.INSUFFICIENT_AVAILABLE_BALANCE, message, HttpStatus.CONFLICT);
  }
}

export class InsufficientHeldBalanceError extends DomainError {
  constructor(message = 'Insufficient held balance') {
    super(ErrorCode.INSUFFICIENT_HELD_BALANCE, message, HttpStatus.CONFLICT);
  }
}

export class DuplicateLedgerPostingError extends DomainError {
  constructor(message = 'Duplicate or partial ledger posting detected') {
    super(ErrorCode.DUPLICATE_LEDGER_POSTING, message, HttpStatus.CONFLICT);
  }
}

export class LedgerIdempotencyMismatchError extends DomainError {
  constructor(message = 'Ledger idempotency key does not match payload') {
    super(ErrorCode.LEDGER_IDEMPOTENCY_MISMATCH, message, HttpStatus.CONFLICT);
  }
}

export class IdempotencyKeyRequiredError extends DomainError {
  constructor(message = 'Idempotency-Key header is required') {
    super(ErrorCode.IDEMPOTENCY_KEY_REQUIRED, message, HttpStatus.BAD_REQUEST);
  }
}

export class IdempotencyKeyMismatchError extends DomainError {
  constructor(message = 'Idempotency-Key was already used with a different request payload') {
    super(ErrorCode.IDEMPOTENCY_KEY_MISMATCH, message, HttpStatus.CONFLICT);
  }
}

export class IdempotencyInFlightError extends DomainError {
  constructor(message = 'A request with this Idempotency-Key is already in progress') {
    super(ErrorCode.IDEMPOTENCY_IN_FLIGHT, message, HttpStatus.CONFLICT);
  }
}
export class BillerNotFoundError extends DomainError {
  constructor(message = 'Biller not found') {
    super(ErrorCode.BILLER_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class BillerServiceNotFoundError extends DomainError {
  constructor(message = 'Biller service not found') {
    super(ErrorCode.BILLER_SERVICE_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class BillerInactiveError extends DomainError {
  constructor(message = 'Biller is disabled') {
    super(ErrorCode.BILLER_INACTIVE, message, HttpStatus.CONFLICT);
  }
}

export class PromotionNotFoundError extends DomainError {
  constructor(message = 'Promotion not found') {
    super(ErrorCode.PROMOTION_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class PromotionOverlapError extends DomainError {
  constructor(message = 'Promotion dates overlap an existing active promotion for this biller') {
    super(ErrorCode.PROMOTION_OVERLAP, message, HttpStatus.CONFLICT);
  }
}

export class InvalidPromotionWindowError extends DomainError {
  constructor(message = 'Promotion start date must be on or before end date') {
    super(ErrorCode.INVALID_PROMOTION_WINDOW, message, HttpStatus.BAD_REQUEST);
  }
}

export class ConfigKeyNotFoundError extends DomainError {
  constructor(key: string) {
    super(ErrorCode.CONFIG_KEY_NOT_FOUND, `Configuration key not found: ${key}`, HttpStatus.NOT_FOUND);
  }
}

export class ConfigNotEditableError extends DomainError {
  constructor(key: string) {
    super(ErrorCode.CONFIG_NOT_EDITABLE, `Configuration key is not runtime-editable: ${key}`, HttpStatus.FORBIDDEN, { key });
  }
}

export class InvalidConfigValueError extends DomainError {
  constructor(message: string, details?: unknown) {
    super(ErrorCode.INVALID_CONFIG_VALUE, message, HttpStatus.BAD_REQUEST, details);
  }
}

export class PaymentReferenceNotFoundError extends DomainError {
  constructor(message = 'Payment reference not found') {
    super(ErrorCode.PAYMENT_REFERENCE_NOT_FOUND, message, HttpStatus.NOT_FOUND);
  }
}

export class PaymentReferenceAmbiguousError extends DomainError {
  constructor(message = 'Payment reference is ambiguous') {
    super(ErrorCode.PAYMENT_REFERENCE_AMBIGUOUS, message, HttpStatus.CONFLICT);
  }
}

export interface ErrorResponseBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
}

export function mapExceptionToErrorResponse(exception: unknown): ErrorResponseBody {
  if (exception instanceof DomainError) {
    return {
      statusCode: exception.httpStatus,
      code: exception.code,
      message: exception.message,
      ...(exception.details !== undefined ? { details: exception.details } : {}),
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const res = exception.getResponse();

    if (typeof res === 'object' && res !== null) {
      const obj = res as { message?: unknown; details?: unknown; code?: unknown };
      if (status === HttpStatus.BAD_REQUEST && Array.isArray(obj.details)) {
        return {
          statusCode: status,
          code: ErrorCode.VALIDATION_FAILED,
          message: typeof obj.message === 'string' ? obj.message : 'Validation failed',
          details: obj.details,
        };
      }
      if (status === HttpStatus.BAD_REQUEST && Array.isArray(obj.message)) {
        return {
          statusCode: status,
          code: ErrorCode.VALIDATION_FAILED,
          message: 'Validation failed',
          details: obj.message.map((m) =>
            typeof m === 'string' ? { field: 'body', message: m } : m,
          ),
        };
      }
      return {
        statusCode: status,
        code: statusToErrorCode(status),
        message: typeof obj.message === 'string' ? obj.message : exception.message,
      };
    }

    return {
      statusCode: status,
      code: statusToErrorCode(status),
      message: typeof res === 'string' ? res : exception.message,
    };
  }

  if (exception instanceof QueryFailedError) {
    const driverError = exception.driverError as { code?: string } | undefined;
    if (driverError?.code === '23505') {
      return {
        statusCode: HttpStatus.CONFLICT,
        code: ErrorCode.CONFLICT,
        message: 'Resource conflict',
      };
    }
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: ErrorCode.INTERNAL_ERROR,
    message: 'Internal server error',
  };
}

function statusToErrorCode(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return ErrorCode.VALIDATION_FAILED;
    case HttpStatus.UNAUTHORIZED:
      return ErrorCode.UNAUTHENTICATED;
    case HttpStatus.FORBIDDEN:
      return ErrorCode.FORBIDDEN;
    case HttpStatus.NOT_FOUND:
      return ErrorCode.NOT_FOUND;
    case HttpStatus.CONFLICT:
      return ErrorCode.CONFLICT;
    default:
      return ErrorCode.INTERNAL_ERROR;
  }
}




