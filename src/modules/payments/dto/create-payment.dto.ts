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

  /**
   * Agent-only hint for legacy in-memory quote flows. Ignored for customers and
   * never used as the payer identity (payer is always the authenticated actor).
   */
  @ApiPropertyOptional({ example: '42', description: 'Agent-only compatibility hint for legacy in-memory quotes; never used as payer identity.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'customerId must be a numeric id' })
  customerId?: string;
}
