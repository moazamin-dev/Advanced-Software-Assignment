import { IsString, Matches } from 'class-validator';
import { LedgerBucket, LedgerEntryType } from '../../../common/contracts/enums';
import { Id } from '../../../common/contracts/views';
import { PageQueryDto, PageResponse } from '../../../common/pagination/pagination';
import { IsEgpAmount, IsEgyptianMobile } from '../../../common/validation/validators';

export interface WalletBalanceResponse {
  walletId: Id;
  currency: 'EGP';
  available: string;
  held: string;
}

export class WalletHistoryQueryDto extends PageQueryDto {}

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
  @IsEgpAmount()
  amount!: string;

  @IsString()
  @Matches(/^\d{12,19}$/, { message: 'pan must be 12 to 19 digits' })
  pan!: string;
}

export class AgentCashTopUpDto {
  @IsEgyptianMobile()
  customerMobile!: string;

  @IsEgpAmount()
  amount!: string;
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
