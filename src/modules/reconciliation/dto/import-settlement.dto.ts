import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class ImportSettlementDto {
  @ApiPropertyOptional({ description: 'Settlement CSV/text payload. Must include rows with payment_ref and status (PAID/FAILED/REFUSED).' })
  @IsString()
  @MinLength(1)
  raw!: string;

  @ApiPropertyOptional({ example: '2026-12-18', description: 'Optional Cairo business date (YYYY-MM-DD) for the settlement file.' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  businessDate?: string;
}
