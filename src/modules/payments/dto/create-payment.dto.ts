import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreatePaymentDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+$/, { message: 'quoteId must be a numeric id' })
  quoteId!: string;

  /**
   * Header `Idempotency-Key` is canonical; this body field is accepted for clients
   * that cannot set headers. Missing key is rejected by the controller.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  idempotencyKey?: string;

  /** TODO(auth): derive from the authenticated principal instead of request body. */
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'payerId must be a numeric id' })
  payerId?: string;

  /** TODO(auth): quote-derived customer is authoritative for now; accepted for compatibility only. */
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/, { message: 'customerId must be a numeric id' })
  customerId?: string;
}
