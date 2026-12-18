import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ActorType } from '../../../common/contracts/enums';
import { AuditEventView, Id } from '../../../common/contracts/views';
import { PageQueryDto } from '../../../common/pagination/pagination';

export class AuditSearchQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: '1-based page number.', example: 1, minimum: 1 })
  declare page: number;

  @ApiPropertyOptional({ description: 'Page size (max 100).', example: 20, minimum: 1, maximum: 100 })
  declare limit: number;

  @ApiPropertyOptional({ example: 'PAY-2026-0001', description: 'Reference code (payment/ref) to filter by.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  @ApiPropertyOptional({ example: '42' })
  @IsOptional()
  @IsString()
  actorId?: Id;

  @ApiPropertyOptional({ enum: ActorType, enumName: 'ActorType' })
  @IsOptional()
  @IsEnum(ActorType)
  actorType?: ActorType;

  @ApiPropertyOptional({ example: 'LOGIN_SUCCEEDED' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ example: 'payments' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  targetTable?: string;

  @ApiPropertyOptional({ example: '1001' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetId?: string;

  @ApiPropertyOptional({ example: 'TOPUPNET_CALLBACK' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  triggerSource?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Inclusive lower bound (ISO date-time).' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'Inclusive upper bound (ISO date-time).' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}

export type AuditLogResponse = AuditEventView;
