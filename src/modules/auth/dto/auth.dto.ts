import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../../common/contracts/enums';
import { IsEgyptianMobile } from '../../../common/validation/validators';
import { AccountResponseDto } from '../../accounts/dto/accounts.dto';

export class RegisterDto {
  @ApiProperty({ example: '+201001234567', description: 'Egyptian mobile number.' })
  @IsEgyptianMobile()
  mobile!: string;

  @ApiProperty({ example: 'Password123', minLength: 8, maxLength: 72, description: 'Password with at least one letter and one digit.' })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'password must contain at least one letter and one digit',
  })
  password!: string;

  @ApiProperty({ example: 'Test User', minLength: 2, maxLength: 120 })
  @IsString()
  @Length(2, 120)
  fullName!: string;
}

export class CreateStaffAccountDto {
  @ApiProperty({ example: '+201001234567', description: 'Egyptian mobile number.' })
  @IsEgyptianMobile()
  mobile!: string;

  @ApiProperty({ example: 'Password123', minLength: 8, maxLength: 72, description: 'Password with at least one letter and one digit.' })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'password must contain at least one letter and one digit',
  })
  password!: string;

  @ApiProperty({ example: 'Agent Name', minLength: 2, maxLength: 120 })
  @IsString()
  @Length(2, 120)
  fullName!: string;

  @ApiPropertyOptional({ enum: Role, enumName: 'Role', default: Role.AGENT, description: 'AGENT (default), SUPPORT, FINANCE_ANALYST or AUDITOR.' })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}

export class LoginDto {
  @ApiProperty({ example: '+201001234567' })
  @IsEgyptianMobile()
  mobile!: string;

  @ApiProperty({ example: 'Password123' })
  @IsString()
  @MinLength(1)
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'Opaque refresh token previously issued by the API.' })
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({ description: 'Optional refresh token to revoke for this session/logout.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  refreshToken?: string;
}

export class AuthResultResponseDto {
  @ApiProperty({ description: 'JWT access token.' })
  accessToken!: string;

  @ApiProperty({ description: 'Refresh token for token rotation.' })
  refreshToken!: string;

  @ApiProperty({ enum: ['Bearer'], example: 'Bearer' })
  tokenType!: 'Bearer';

  @ApiProperty({ example: 900, description: 'Access token lifetime in seconds.' })
  expiresIn!: number;

  @ApiProperty({ type: () => AccountResponseDto })
  account!: AccountResponseDto;
}

export interface AuthResultResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  account: AccountResponseDto;
}
