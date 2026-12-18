import { ApiProperty } from '@nestjs/swagger';

/** Shared error envelope used by the global HttpExceptionFilter. */
export class ApiErrorResponseDto {
  @ApiProperty({ example: 'VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ example: 'Request validation failed' })
  message!: string;

  @ApiProperty({ required: false, example: { errors: [{ field: 'mobile', message: 'invalid' }] } })
  details?: Record<string, unknown>;
}

export class ApiOkEnvelopeDto {
  @ApiProperty({ example: true })
  ok!: boolean;
}
