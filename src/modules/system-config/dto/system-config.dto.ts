import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateSystemConfigDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  value!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}

export class DailyTotalsQueryDto {
  @IsString()
  @MinLength(10)
  @MaxLength(10)
  date!: string;
}
