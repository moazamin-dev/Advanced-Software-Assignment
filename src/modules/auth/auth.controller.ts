import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Public } from '../../common/security/security';
import { AccountsService } from '../accounts/accounts.service';
import { AuthResult, AuthService } from './auth.service';
import {
  AuthResultResponse,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  RequestOtpDto,
  RequestOtpResponse,
} from './dto/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('registration/otp')
  @Public()
  async requestOtp(@Body() dto: RequestOtpDto): Promise<RequestOtpResponse> {
    return this.auth.requestRegistrationOtp(dto.mobile);
  }

  @Post('register')
  @Public()
  async register(@Body() dto: RegisterDto): Promise<AuthResultResponse> {
    const result = await this.auth.register(dto);
    return toAuthResultResponse(result);
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto): Promise<AuthResultResponse> {
    const result = await this.auth.login(dto);
    return toAuthResultResponse(result);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() dto: RefreshTokenDto): Promise<AuthResultResponse> {
    const result = await this.auth.refresh(dto.refreshToken);
    return toAuthResultResponse(result);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentActor() actor: AuthenticatedActor,
    @Body() dto: LogoutDto,
  ): Promise<void> {
    await this.auth.logout(actor, dto?.refreshToken);
  }
}

function toAuthResultResponse(result: AuthResult): AuthResultResponse {
  return {
    accessToken: result.tokens.accessToken,
    refreshToken: result.tokens.refreshToken,
    tokenType: 'Bearer',
    expiresIn: result.tokens.expiresIn,
    account: AccountsService.toResponse(result.account),
  };
}
