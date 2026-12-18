import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreatePaymentDto {
  @ApiProperty({ example: '1001', description: 'Quote id to pay.' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+$/, { message: 'quoteId must be a numeric id' })
  quoteId!: string;

  /**
   * Header `Idempotency-Key` is canonical; this body field is accepted for clients
   * that cannot set headers. Missing key is rejected by the controller.
   */
  @ApiPropertyOptional({ description: 'Optional body fallback for idempotency key. Prefer the Idempotency-Key header.', maxLength: 128 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  idempotencyKey?: string;

  /** TODO(auth): derive from the authenticated principal instead of request body. */
  @ApiPropertyOptional({ example: '42', description: 'Compatibility field; payer is derived from the authenticated actor.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'payerId must be a numeric id' })
  payerId?: string;

  /** TODO(auth): quote-derived customer is authoritative for now; accepted for compatibility only. */
  @ApiPropertyOptional({ example: '42', description: 'Compatibility field for agents; quote/customer context is authoritative.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'customerId must be a numeric id' })
  customerId?: string;
}
