import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AccountStatus, Role, VerificationLevel } from '../../../common/contracts/enums';
import { Id } from '../../../common/contracts/views';
import {
  UPGRADE_REASON_MAX_LENGTH,
  UPGRADE_REASON_MIN_LENGTH,
} from '../accounts.constants';

export class UpgradeVerificationDto {
  @ApiProperty({
    example: 'KYC documents reviewed',
    minLength: UPGRADE_REASON_MIN_LENGTH,
    maxLength: UPGRADE_REASON_MAX_LENGTH,
    description: 'Audit reason for upgrading account verification level.',
  })
  @IsString()
  @MinLength(UPGRADE_REASON_MIN_LENGTH)
  @MaxLength(UPGRADE_REASON_MAX_LENGTH)
  reason!: string;
}

export class RequestVerificationDto {
  @ApiPropertyOptional({
    example: 'National ID and utility bill attached',
    description: 'Optional note for the admin reviewing the request.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DecideVerificationRequestDto {
  @ApiProperty({
    example: 'KYC documents reviewed',
    minLength: UPGRADE_REASON_MIN_LENGTH,
    maxLength: UPGRADE_REASON_MAX_LENGTH,
    description: 'Decision reason stored in the audit trail.',
  })
  @IsString()
  @MinLength(UPGRADE_REASON_MIN_LENGTH)
  @MaxLength(UPGRADE_REASON_MAX_LENGTH)
  reason!: string;
}

export type VerificationRequestStatusView =
  | 'PENDING'
  | 'APPROVED'
  | 'DECLINED'
  | 'ALREADY_VERIFIED'
  | 'NONE';

export interface VerificationRequestResponse {
  id: Id | null;
  accountId: Id;
  status: VerificationRequestStatusView;
  note: string | null;
  requestedAt: Date | null;
  decidedBy: Id | null;
  decidedAt: Date | null;
  decisionReason: string | null;
}

export class AccountResponseDto {
  @ApiProperty({ example: '123' })
  id!: Id;

  @ApiProperty({ example: '+201001234567' })
  mobile!: string;

  @ApiProperty({ example: 'Test User' })
  fullName!: string;

  @ApiProperty({ enum: Role, enumName: 'Role' })
  role!: Role;

  @ApiProperty({ enum: VerificationLevel, enumName: 'VerificationLevel' })
  verificationLevel!: VerificationLevel;

  @ApiProperty({ enum: AccountStatus, enumName: 'AccountStatus' })
  status!: AccountStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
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
