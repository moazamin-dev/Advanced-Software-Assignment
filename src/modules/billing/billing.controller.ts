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
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { BillingService, AmountOutOfRangeError, BillerNotAvailableError, QuoteExpiredError, QuoteNotFoundError } from './billing.service';
import { CreateQuoteDto } from './dto/create-quote.dto';
import { BillerUnavailableError, InvalidSubscriberError } from '../../integrations/billers/stub-biller.adapter';

@ApiTags('Billing / Quotes')
@Controller()
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  /** Any authenticated account can browse the active biller catalog. */
  @Get('billers')
  @ApiPaylinkEndpoint({
    summary: 'List active billers (billing view)',
    description:
      'Returns active billers available for quoting/payment. Authenticated endpoint (any logged-in role) in this controller; see also public /catalog/billers for catalog fields.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'AUDITOR', 'FINANCE_ANALYST'] },
    errors: [401, 403],
  })
  @ApiOkResponse({ description: 'List of active billers.', schema: { type: 'object', properties: { billers: { type: 'array', items: { type: 'object', additionalProperties: true } } } } })
  async listBillers() {
    const billers = await this.billingService.listBillers();
    return { billers };
  }

  @Post('quotes')
  @Roles(Role.CUSTOMER, Role.AGENT)
  @ApiPaylinkEndpoint({
    summary: 'Create a payment quote',
    description:
      'Creates/returns a quote for a biller inquiry. Amounts are EGP decimal strings (exact domain handling). Quote validity/expiry is enforced server-side. ' +
      'Agents may quote for a customer (customerId honored only for AGENT); customers quote for themselves.',
    auth: { bearer: true, roles: ['CUSTOMER', 'AGENT'] },
    errors: [400, 401, 403, 404, 503],
  })
  @ApiBody({ type: CreateQuoteDto })
  @ApiOkResponse({ description: 'Quote created/found.', schema: { type: 'object', additionalProperties: true } })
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
