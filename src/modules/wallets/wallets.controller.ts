import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { Money } from '../../common/money/money';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { IDEMPOTENCY_ENDPOINTS, IDEMPOTENCY_HEADER } from '../idempotency/idempotency.constants';
import { Idempotent, IdempotencyInterceptor } from '../idempotency/idempotency.interceptor';
import {
  AgentCashTopUpDto,
  AgentCashTopUpResult,
  AgentCashTopUpResultDto,
  CardTopUpDto,
  CardTopUpResult,
  CardTopUpResultDto,
  WalletBalanceResponse,
  WalletBalanceResponseDto,
  WalletHistoryQueryDto,
  WalletHistoryResponse,
  WalletHistoryResponseDto,
} from './dto/wallets.dto';
import { TopUpsService } from './topups.service';
import { WalletsService } from './wallets.service';

@ApiTags('Wallets')
@Controller()
export class WalletsController {
  constructor(
    private readonly wallets: WalletsService,
    private readonly topUps: TopUpsService,
  ) {}

  @Get('wallets/me')
  @Roles(Role.CUSTOMER, Role.AGENT)
  @ApiPaylinkEndpoint({
    summary: 'Get my wallet balances',
    description:
      'Returns the authenticated actor\'s wallet balances (available/held) in EGP. Money is returned as exact decimal strings; business-date-sensitive features use Africa/Cairo.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT'] },
    errors: [401, 403, 404],
  })
  @ApiOkResponse({ type: WalletBalanceResponseDto })
  async balance(@CurrentActor() actor: AuthenticatedActor): Promise<WalletBalanceResponse> {
    return this.wallets.getBalances(actor);
  }

  @Get('wallets/me/history')
  @Roles(Role.CUSTOMER, Role.AGENT)
  @ApiPaylinkEndpoint({
    summary: 'Get my wallet ledger history',
    description:
      'Returns paginated ledger entries for the authenticated actor\'s wallet. Amounts are exact EGP decimal strings.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT'] },
    errors: [400, 401, 403, 404],
  })
  @ApiOkResponse({ type: WalletHistoryResponseDto })
  async history(
    @CurrentActor() actor: AuthenticatedActor,
    @Query() query: WalletHistoryQueryDto,
  ): Promise<WalletHistoryResponse> {
    return this.wallets.getHistory(actor, query);
  }

  @Post('topups/card')
  @Roles(Role.CUSTOMER, Role.AGENT)
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent(IDEMPOTENCY_ENDPOINTS.cardTopUp)
  @ApiPaylinkEndpoint({
    summary: 'Top up wallet by card',
    description:
      'Credits the authenticated customer/agent wallet via a card top-up. Idempotent: provide Idempotency-Key header (or supported body field) to safely retry. Amount is EGP exact decimal; daily limits use Cairo business dates.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Unique key for safe retries of the same top-up request.' })
  @ApiBody({ type: CardTopUpDto })
  @ApiOkResponse({ type: CardTopUpResultDto })
  async cardTopUp(
    @CurrentActor() actor: AuthenticatedActor,
    @Body() dto: CardTopUpDto,
    @Headers(IDEMPOTENCY_HEADER) idempotencyKey: string,
  ): Promise<CardTopUpResult> {
    return this.topUps.cardTopUp(actor, {
      amount: Money.from(dto.amount),
      pan: dto.pan,
      idempotencyKey,
    });
  }

  @Post('topups/agent-cash')
  @Roles(Role.AGENT)
  @UseInterceptors(IdempotencyInterceptor)
  @Idempotent(IDEMPOTENCY_ENDPOINTS.agentCashTopUp)
  @ApiPaylinkEndpoint({
    summary: 'Agent cash top-up for a customer',
    description:
      'Agent-only cash top-up: debits agent wallet and credits the target customer wallet. Idempotent via Idempotency-Key. Amounts are EGP exact decimals; velocity/daily limits apply using Cairo business dates.',
    auth: { bearer: true, roles: ['AGENT'] },
    errors: [400, 401, 403, 404, 409],
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Unique key for safe retries of the same top-up request.' })
  @ApiBody({ type: AgentCashTopUpDto })
  @ApiOkResponse({ type: AgentCashTopUpResultDto })
  async agentCashTopUp(
    @CurrentActor() actor: AuthenticatedActor,
    @Body() dto: AgentCashTopUpDto,
    @Headers(IDEMPOTENCY_HEADER) idempotencyKey: string,
  ): Promise<AgentCashTopUpResult> {
    return this.topUps.agentCashTopUp(actor, {
      customerMobile: dto.customerMobile,
      amount: Money.from(dto.amount),
      idempotencyKey,
    });
  }
}
