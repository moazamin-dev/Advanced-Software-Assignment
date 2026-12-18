import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateQuoteDto {
  @ApiProperty({ example: 'TOPUPNET', description: 'Biller code.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  billerCode!: string;

  @ApiProperty({ example: '01000000000', description: 'Subscriber/account identifier as required by the biller service.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  subscriberIdentifier!: string;

  @ApiPropertyOptional({ example: 'MOBILE_TOPUP', description: 'Service code when the biller has multiple services.' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  serviceCode?: string;

  /**
   * Required for amount-entry billers (e.g. TopUpNet). Decimal string.
   */
  @ApiPropertyOptional({ example: '50.00', description: 'Requested amount as EGP decimal string (up to 2 dp). Required for amount-entry billers (e.g. TopUpNet).' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/, { message: 'requestedAmount must be a decimal with up to 2 dp' })
  requestedAmount?: string;

  /**
   * Only honored for AGENT-quoted inquiries; customers always quote for themselves.
   * Kept optional so agents can name the customer account the quote belongs to.
   */
  @ApiPropertyOptional({ example: '42', description: 'Customer account id. Only honored for AGENT quotes; customers quote for themselves.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'customerId must be a numeric id' })
  customerId?: string;
}
