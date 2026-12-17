import { IsString, MaxLength, MinLength } from 'class-validator';
import { AccountStatus, Role, VerificationLevel } from '../../../common/contracts/enums';
import { Id } from '../../../common/contracts/views';
import {
  UPGRADE_REASON_MAX_LENGTH,
  UPGRADE_REASON_MIN_LENGTH,
} from '../accounts.constants';

export class UpgradeVerificationDto {
  @IsString()
  @MinLength(UPGRADE_REASON_MIN_LENGTH)
  @MaxLength(UPGRADE_REASON_MAX_LENGTH)
  reason!: string;
}

export interface AccountResponse {
  id: Id;
  mobile: string;
  fullName: string;
  role: Role;
  verificationLevel: VerificationLevel;
  status: AccountStatus;
  createdAt: Date;
}
