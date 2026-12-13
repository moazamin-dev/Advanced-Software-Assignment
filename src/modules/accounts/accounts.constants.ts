import { AccountStatus, VerificationLevel } from '../../common/contracts/enums';

export const ACCOUNT_NAME_MIN_LENGTH = 2;
export const ACCOUNT_NAME_MAX_LENGTH = 120;
export const UPGRADE_REASON_MIN_LENGTH = 5;
export const UPGRADE_REASON_MAX_LENGTH = 255;

export const ALLOWED_VERIFICATION_LEVELS = [
  VerificationLevel.BASIC,
  VerificationLevel.VERIFIED,
] as const;

export const ALLOWED_ACCOUNT_STATUSES = [
  AccountStatus.ACTIVE,
  AccountStatus.BLOCKED,
  AccountStatus.VELOCITY_BLOCKED,
] as const;
