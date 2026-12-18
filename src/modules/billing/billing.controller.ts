import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { BillingService, AmountOutOfRangeError, BillerNotAvailableError, QuoteExpiredError, QuoteNotFoundError } from './billing.service';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { BillerUnavailableError, InvalidSubscriberError } from '../../integrations/billers/stub-biller.adapter';

@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  /** Any authenticated account can browse the active biller catalog. */
  @Get('billers')
  async listBillers() {
    const billers = await this.billingService.listBillers();
    return { billers };
  }

  @Post('quotes')
  @Roles(Role.CUSTOMER, Role.AGENT)
  async createQuote(
    @Body() dto: CreateQuoteDto,
    @CurrentActor() actor?: AuthenticatedActor,
  ) {
    if (!actor) throw new UnauthorizedException('Authenticated actor is required');
    try {
      return await this.billingService.inquire({
        billerCode: dto.billerCode,
        serviceCode: dto.serviceCode,
        subscriberIdentifier: dto.subscriberIdentifier,
        requestedAmount: dto.requestedAmount,
        // Agents may create a quote for a customer; customers are always themselves.
        customerId: actor.role === Role.AGENT ? dto.customerId ?? actor.accountId : actor.accountId,
        now: new Date(),
      });
    } catch (err) {
      if (err instanceof AmountOutOfRangeError) {
        throw new BadRequestException(err.message);
      }
      if (err instanceof InvalidSubscriberError) {
        throw new BadRequestException(err.message);
      }
      if (err instanceof BillerNotAvailableError || err instanceof BillerUnavailableError) {
        throw new ServiceUnavailableException(err.message);
      }
      if (err instanceof QuoteNotFoundError) {
        throw new NotFoundException(err.message);
      }
      if (err instanceof QuoteExpiredError) {
        throw new BadRequestException(err.message);
      }
      if (err instanceof Error) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }
}
