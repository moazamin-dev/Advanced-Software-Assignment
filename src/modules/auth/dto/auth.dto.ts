import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { IsEgyptianMobile } from '../../../common/validation/validators';
import { AccountResponseDto } from '../../accounts/dto/accounts.dto';

export class RequestOtpDto {
  @ApiProperty({ example: '+201001234567', description: 'Egyptian mobile number (normalized by server).' })
  @IsEgyptianMobile()
  mobile!: string;
}

export class RegisterDto {
  @ApiProperty({ example: '+201001234567', description: 'Egyptian mobile number.' })
  @IsEgyptianMobile()
  mobile!: string;

  @ApiProperty({ example: '123456', description: '6-digit OTP sent to the mobile number.' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'otp must be a 6-digit code' })
  otp!: string;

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

export class RequestOtpResponseDto {
  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: Date;

  @ApiProperty({ example: 60, description: 'Seconds until another OTP can be requested.' })
  resendAfterSeconds!: number;
}

export interface RequestOtpResponse {
  expiresAt: Date;
  resendAfterSeconds: number;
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
