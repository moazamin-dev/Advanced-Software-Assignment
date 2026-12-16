import { IsString, MaxLength, MinLength } from 'class-validator';

export class SupportReasonDto {
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}
