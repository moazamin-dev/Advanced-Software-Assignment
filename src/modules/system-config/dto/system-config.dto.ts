import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateSystemConfigDto {
  @ApiProperty({ example: 'true', description: 'New config value (string-encoded; validated by server by key).' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  value!: string;

  @ApiProperty({ example: 'Enable feature for pilot', minLength: 5, maxLength: 255 })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}

export class DailyTotalsQueryDto {
  @ApiProperty({ example: '2026-12-18', description: 'Cairo business date (YYYY-MM-DD).' })
  @IsString()
  @MinLength(10)
  @MaxLength(10)
  date!: string;
}
