import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { Money } from '../../common/money/money';
import { CurrentActor, Roles } from '../../common/security/security';
import { IDEMPOTENCY_ENDPOINTS, IDEMPOTENCY_HEADER } from '../idempotency/idempotency.constants';
import { Idempotent, IdempotencyInterceptor } from '../idempotency/idempotency.interceptor';
import {
  AgentCashTopUpDto,
  AgentCashTopUpResult,
  CardTopUpDto,
  CardTopUpResult,
  WalletBalanceResponse,
  WalletHistoryQueryDto,
  WalletHistoryResponse,
} from './dto/wallets.dto';
import { TopUpsService } from './topups.service';
import { WalletsService } from './wallets.service';

@Controller()
export class WalletsController {
  constructor(
    private readonly wallets: WalletsService,
    private readonly topUps: TopUpsService,
  ) {}

  @Get('wallets/me')
  @Roles(Role.CUSTOMER, Role.AGENT)
  async balance(@CurrentActor() actor: AuthenticatedActor): Promise<WalletBalanceResponse> {
    return this.wallets.getBalances(actor);
  }

  @Get('wallets/me/history')
  @Roles(Role.CUSTOMER, Role.AGENT)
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
