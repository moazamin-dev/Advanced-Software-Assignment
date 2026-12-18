import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  BillerServiceKind,
  BillerType,
  FeeStrategyType,
  InputFieldDataType,
} from '../../../common/contracts/enums';

export class InputFieldDto {
  @ApiProperty({ example: 'mobileNumber' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_]+$/)
  name!: string;

  @ApiProperty({ example: 'Mobile Number' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  label!: string;

  @ApiProperty({ enum: InputFieldDataType, enumName: 'InputFieldDataType' })
  @IsEnum(InputFieldDataType)
  dataType!: InputFieldDataType;

  @ApiProperty({ example: true })
  @IsBoolean()
  required!: boolean;

  @ApiPropertyOptional({ example: '^01[0-2,5]\\d{8}$', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  validationRegex?: string | null;

  @ApiProperty({ example: 1, minimum: 0 })
  @IsInt()
  @Min(0)
  displayOrder!: number;
}

export class CreateServiceDto {
  @ApiProperty({ example: 'MOBILE_TOPUP' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_]+$/)
  code!: string;

  @ApiProperty({ example: 'Mobile Top-up' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: BillerServiceKind, enumName: 'BillerServiceKind' })
  @IsEnum(BillerServiceKind)
  serviceKind!: BillerServiceKind;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: () => [InputFieldDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InputFieldDto)
  inputFields?: InputFieldDto[];
}

export class CreateBillerDto {
  @ApiProperty({ example: 'TOPUPNET' })
  @IsString()
  @MinLength(2)
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9_]+$/)
  code!: string;

  @ApiProperty({ example: 'TopUpNet' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: BillerType, enumName: 'BillerType' })
  @IsEnum(BillerType)
  billerType!: BillerType;

  @ApiProperty({ enum: FeeStrategyType, enumName: 'FeeStrategyType' })
  @IsEnum(FeeStrategyType)
  feeStrategyType!: FeeStrategyType;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true, example: { percent: 1.5 } })
  @IsOptional()
  @IsObject()
  feeConfig?: Record<string, unknown> | null;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ type: () => [CreateServiceDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateServiceDto)
  services?: CreateServiceDto[];
}

export class UpdateBillerDto {
  @ApiPropertyOptional({ example: 'TopUpNet' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: BillerType, enumName: 'BillerType' })
  @IsOptional()
  @IsEnum(BillerType)
  billerType?: BillerType;

  @ApiPropertyOptional({ enum: FeeStrategyType, enumName: 'FeeStrategyType' })
  @IsOptional()
  @IsEnum(FeeStrategyType)
  feeStrategyType?: FeeStrategyType;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true })
  @IsOptional()
  @IsObject()
  feeConfig?: Record<string, unknown> | null;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateServiceDto {
  @ApiPropertyOptional({ example: 'Mobile Top-up' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: BillerServiceKind, enumName: 'BillerServiceKind' })
  @IsOptional()
  @IsEnum(BillerServiceKind)
  serviceKind?: BillerServiceKind;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplaceFieldsDto {
  @ApiProperty({ type: () => [InputFieldDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InputFieldDto)
  fields!: InputFieldDto[];
}

export class CreatePromotionDto {
  @ApiProperty({ example: '1', description: 'Biller id.' })
  @IsString()
  @MinLength(1)
  billerId!: string;

  @ApiProperty({ example: '2026-12-01', description: 'Cairo business date (YYYY-MM-DD).' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate!: string;

  @ApiProperty({ example: '2026-12-31', description: 'Cairo business date (YYYY-MM-DD).' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate!: string;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePromotionDto {
  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  billerId?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
