import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class SupportReasonDto {
  @ApiProperty({ example: 'Suspicious activity reported by customer', minLength: 5, maxLength: 255 })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}
