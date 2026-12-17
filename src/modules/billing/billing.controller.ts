import { BadRequestException, Body, Controller, Get, NotFoundException, Post, ServiceUnavailableException } from '@nestjs/common';
import { BillingService, AmountOutOfRangeError, BillerNotAvailableError, QuoteExpiredError, QuoteNotFoundError } from './billing.service';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { BillerUnavailableError, InvalidSubscriberError } from '../../integrations/billers/stub-biller.adapter';

@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  // TODO(auth): public for Phase 1 inquiry slice; add auth/role guards when accounts/auth lands.
  @Get('billers')
  async listBillers() {
    const billers = await this.billingService.listBillers();
    return { billers };
  }

  // TODO(auth): public for Phase 1 inquiry slice; require authenticated customer identity and use it for quote.customerId.
  @Post('quotes')
  async createQuote(@Body() dto: CreateQuoteDto) {
    try {
      return await this.billingService.inquire({
        billerCode: dto.billerCode,
        serviceCode: dto.serviceCode,
        subscriberIdentifier: dto.subscriberIdentifier,
        requestedAmount: dto.requestedAmount,
        customerId: dto.customerId,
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
