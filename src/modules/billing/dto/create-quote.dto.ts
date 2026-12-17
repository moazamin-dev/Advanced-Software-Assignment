import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateQuoteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  billerCode!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  subscriberIdentifier!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  serviceCode?: string;

  /**
   * Required for amount-entry billers (e.g. TopUpNet). Decimal string.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/, { message: 'requestedAmount must be a decimal with up to 2 dp' })
  requestedAmount?: string;

  /**
   * TODO(auth): remove once auth/accounts slice provides authenticated customer identity.
   * For now accepts an existing account id for FK integrity; defaults to seeded placeholder.
   */
  @IsOptional()
  @IsString()
  customerId?: string;
}
