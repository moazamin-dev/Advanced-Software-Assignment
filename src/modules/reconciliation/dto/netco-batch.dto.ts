import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class UploadNetCoBatchDto {
  @ApiPropertyOptional({
    example: '2026-12-20',
    description: 'Cairo business date of the payments to upload. Defaults to today in Africa/Cairo.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'businessDate must be YYYY-MM-DD' })
  businessDate?: string;
}

export class ImportNetCoResultsDto {
  @ApiProperty({
    description:
      'NetCo result CSV: paylinkReference,status,billerReference,amountPiasters (status PAID or REFUSED).',
  })
  @IsString()
  @MinLength(1)
  raw!: string;

  @ApiPropertyOptional({
    example: '2026-12-20',
    description: 'Optional Cairo business date recorded with flagged discrepancies.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  businessDate?: string;
}
