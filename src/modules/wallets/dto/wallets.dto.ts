import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { LedgerBucket, LedgerEntryType } from '../../../common/contracts/enums';
import { Id } from '../../../common/contracts/views';
import { PageQueryDto, PageResponse } from '../../../common/pagination/pagination';
import { IsEgpAmount, IsEgyptianMobile } from '../../../common/validation/validators';

export class WalletBalanceResponseDto {
  @ApiProperty({ example: '10' })
  walletId!: Id;

  @ApiProperty({ enum: ['EGP'], example: 'EGP' })
  currency!: 'EGP';

  @ApiProperty({ example: '150.00', description: 'Available balance in EGP (exact decimal string).' })
  available!: string;

  @ApiProperty({ example: '25.00', description: 'Held balance in EGP (exact decimal string).' })
  held!: string;
}

export interface WalletBalanceResponse {
  walletId: Id;
  currency: 'EGP';
  available: string;
  held: string;
}

export class WalletHistoryQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ example: 1, minimum: 1, description: '1-based page number.' })
  declare page: number;

  @ApiPropertyOptional({ example: 20, minimum: 1, maximum: 100, description: 'Page size (max 100).' })
  declare limit: number;
}

export class LedgerEntryResponseDto {
  @ApiProperty({ example: '501' })
  id!: Id;

  @ApiProperty({ enum: LedgerEntryType, enumName: 'LedgerEntryType' })
  type!: LedgerEntryType;

  @ApiProperty({ enum: LedgerBucket, enumName: 'LedgerBucket' })
  bucket!: LedgerBucket;

  @ApiProperty({ example: '25.00', description: 'EGP amount as exact decimal string.' })
  amount!: string;

  @ApiProperty({ enum: ['CREDIT', 'DEBIT'] })
  direction!: 'CREDIT' | 'DEBIT';

  @ApiProperty({ enum: ['EGP'], example: 'EGP' })
  currency!: 'EGP';

  @ApiProperty({ example: 'PAY-2026-0001' })
  reference!: string;

  @ApiPropertyOptional({ example: 'COMPLETED', nullable: true })
  paymentStatus!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class WalletHistoryResponseDto {
  @ApiProperty({ type: () => [LedgerEntryResponseDto] })
  data!: LedgerEntryResponseDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: false })
  hasNext!: boolean;
}

export interface LedgerEntryResponse {
  id: Id;
  type: LedgerEntryType;
  bucket: LedgerBucket;
  amount: string;
  direction: 'CREDIT' | 'DEBIT';
  currency: 'EGP';
  reference: string;
  paymentStatus: string | null;
  createdAt: Date;
}

export type WalletHistoryResponse = PageResponse<LedgerEntryResponse>;

export class CardTopUpDto {
  @ApiProperty({ example: '100.00', description: 'EGP amount as decimal string (max 2 decimal places).' })
  @IsEgpAmount()
  amount!: string;

  @ApiProperty({ example: '4111111111111111', description: 'Card PAN (12-19 digits). Never stored; only last4 is retained.' })
  @IsString()
  @Matches(/^\d{12,19}$/, { message: 'pan must be 12 to 19 digits' })
  pan!: string;
}

export class AgentCashTopUpDto {
  @ApiProperty({ example: '+201001234567', description: 'Customer mobile number receiving the cash top-up.' })
  @IsEgyptianMobile()
  customerMobile!: string;

  @ApiProperty({ example: '50.00', description: 'EGP amount as decimal string (max 2 decimal places).' })
  @IsEgpAmount()
  amount!: string;
}

export class CardTopUpResultDto {
  @ApiProperty({ example: 'TOPUP-123' })
  reference!: string;

  @ApiProperty({ example: '10' })
  walletId!: Id;

  @ApiProperty({ enum: ['EGP'], example: 'EGP' })
  currency!: 'EGP';

  @ApiProperty({ example: '100.00' })
  amount!: string;

  @ApiProperty({ example: '1111' })
  cardLast4!: string;

  @ApiProperty({ example: '250.00' })
  availableBalance!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class AgentCashTopUpResultDto {
  @ApiProperty({ example: 'TOPUP-124' })
  reference!: string;

  @ApiProperty({ enum: ['EGP'], example: 'EGP' })
  currency!: 'EGP';

  @ApiProperty({ example: '50.00' })
  amount!: string;

  @ApiProperty({ example: '11' })
  customerWalletId!: Id;

  @ApiProperty({ example: '150.00' })
  customerAvailableBalance!: string;

  @ApiProperty({ example: '12' })
  agentWalletId!: Id;

  @ApiProperty({ example: '950.00' })
  agentAvailableBalance!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export interface CardTopUpResult {
  reference: string;
  walletId: Id;
  currency: 'EGP';
  amount: string;
  cardLast4: string;
  availableBalance: string;
  createdAt: Date;
}

export interface AgentCashTopUpResult {
  reference: string;
  currency: 'EGP';
  amount: string;
  customerWalletId: Id;
  customerAvailableBalance: string;
  agentWalletId: Id;
  agentAvailableBalance: string;
  createdAt: Date;
}
