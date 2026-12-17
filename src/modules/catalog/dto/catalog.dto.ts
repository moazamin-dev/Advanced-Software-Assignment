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
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_]+$/)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  label!: string;

  @IsEnum(InputFieldDataType)
  dataType!: InputFieldDataType;

  @IsBoolean()
  required!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  validationRegex?: string | null;

  @IsInt()
  @Min(0)
  displayOrder!: number;
}

export class CreateServiceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[A-Za-z0-9_]+$/)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsEnum(BillerServiceKind)
  serviceKind!: BillerServiceKind;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InputFieldDto)
  inputFields?: InputFieldDto[];
}

export class CreateBillerDto {
  @IsString()
  @MinLength(2)
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9_]+$/)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsEnum(BillerType)
  billerType!: BillerType;

  @IsEnum(FeeStrategyType)
  feeStrategyType!: FeeStrategyType;

  @IsOptional()
  @IsObject()
  feeConfig?: Record<string, unknown> | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateServiceDto)
  services?: CreateServiceDto[];
}

export class UpdateBillerDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(BillerType)
  billerType?: BillerType;

  @IsOptional()
  @IsEnum(FeeStrategyType)
  feeStrategyType?: FeeStrategyType;

  @IsOptional()
  @IsObject()
  feeConfig?: Record<string, unknown> | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateServiceDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(BillerServiceKind)
  serviceKind?: BillerServiceKind;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplaceFieldsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InputFieldDto)
  fields!: InputFieldDto[];
}

export class CreatePromotionDto {
  @IsString()
  @MinLength(1)
  billerId!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePromotionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  billerId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
