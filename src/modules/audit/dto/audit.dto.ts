import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ActorType } from '../../../common/contracts/enums';
import { AuditEventView, Id } from '../../../common/contracts/views';
import { PageQueryDto } from '../../../common/pagination/pagination';

export class AuditSearchQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  @IsOptional()
  @IsString()
  actorId?: Id;

  @IsOptional()
  @IsEnum(ActorType)
  actorType?: ActorType;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  targetTable?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  triggerSource?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}

export type AuditLogResponse = AuditEventView;
