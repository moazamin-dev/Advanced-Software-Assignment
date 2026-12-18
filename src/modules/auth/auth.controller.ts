import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBody, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Public } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { AccountsService } from '../accounts/accounts.service';
import { AuthResult, AuthService } from './auth.service';
import {
  AuthResultResponse,
  AuthResultResponseDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  RequestOtpDto,
  RequestOtpResponse,
  RequestOtpResponseDto,
} from './dto/auth.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('registration/otp')
  @Public()
  @ApiPaylinkEndpoint({
    summary: 'Request registration OTP',
    description:
      'Starts customer registration by sending a one-time password to the Egyptian mobile number. Public endpoint. Rate-limited by resend/attempt rules.',
    auth: 'public',
    errors: [400, 409, 429],
  })
  @ApiBody({ type: RequestOtpDto })
  @ApiOkResponse({ type: RequestOtpResponseDto, description: 'OTP accepted; returns expiry and resend cooldown.' })
  async requestOtp(@Body() dto: RequestOtpDto): Promise<RequestOtpResponse> {
    return this.auth.requestRegistrationOtp(dto.mobile);
  }

  @Post('register')
  @Public()
  @ApiPaylinkEndpoint({
    summary: 'Register customer account',
    description:
      'Verifies OTP and creates a CUSTOMER account with a wallet. Public endpoint. Returns access/refresh tokens.',
    auth: 'public',
    errors: [400, 409, 429],
  })
  @ApiBody({ type: RegisterDto })
  @ApiOkResponse({ type: AuthResultResponseDto, description: 'Account created and authenticated.' })
  async register(@Body() dto: RegisterDto): Promise<AuthResultResponse> {
    const result = await this.auth.register(dto);
    return toAuthResultResponse(result);
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiPaylinkEndpoint({
    summary: 'Login',
    description:
      'Authenticates by mobile + password and issues access/refresh tokens. Public endpoint. Failed attempts may lock the account temporarily.',
    auth: 'public',
    errors: [400, 401, 403],
  })
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({ type: AuthResultResponseDto, description: 'Authenticated.' })
  async login(@Body() dto: LoginDto): Promise<AuthResultResponse> {
    const result = await this.auth.login(dto);
    return toAuthResultResponse(result);
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiPaylinkEndpoint({
    summary: 'Refresh access token',
    description:
      'Rotates a refresh token and returns a new access/refresh token pair. Public endpoint (token-based). Reuse/invalid tokens are rejected.',
    auth: 'public',
    errors: [400, 401],
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiOkResponse({ type: AuthResultResponseDto, description: 'Tokens rotated.' })
  async refresh(@Body() dto: RefreshTokenDto): Promise<AuthResultResponse> {
    const result = await this.auth.refresh(dto.refreshToken);
    return toAuthResultResponse(result);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiPaylinkEndpoint({
    summary: 'Logout',
    description:
      'Revokes refresh token(s) for the authenticated actor. If refreshToken is provided, revokes that token; otherwise revokes all sessions/tokens for the account.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'AUDITOR', 'FINANCE_ANALYST'] },
    errors: [400, 401],
  })
  @ApiBody({ type: LogoutDto, required: false })
  @ApiNoContentResponse({ description: 'Logged out.' })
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
