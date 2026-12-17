import { IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { IsEgyptianMobile } from '../../../common/validation/validators';
import { AccountResponse } from '../../accounts/dto/accounts.dto';

export class RequestOtpDto {
  @IsEgyptianMobile()
  mobile!: string;
}

export class RegisterDto {
  @IsEgyptianMobile()
  mobile!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'otp must be a 6-digit code' })
  otp!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'password must contain at least one letter and one digit',
  })
  password!: string;

  @IsString()
  @Length(2, 120)
  fullName!: string;
}

export class LoginDto {
  @IsEgyptianMobile()
  mobile!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  refreshToken?: string;
}

export interface RequestOtpResponse {
  expiresAt: Date;
  resendAfterSeconds: number;
}

export interface AuthResultResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  account: AccountResponse;
}
