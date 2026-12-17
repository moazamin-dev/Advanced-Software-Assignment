import {
  BillInquiryRequest,
  BillQuote,
  BillerAdapter,
  BillerCode,
  BillerPaymentRequest,
  BillerResult,
} from '../../contracts';
import { BillerHttpClientPort } from '../../shared/http/biller-http.types';
import { toMinorUnits } from '../../shared/money/egp-minor-units';
import { TOPUPNET_BILLER_CODE } from './topupnet.contract';
import { TopUpNetClient, TopUpNetClientOptions } from './topupnet.client';
import {
  indeterminateResult,
  mapInquiryResponse,
  mapResultResponse,
} from './topupnet.mapper';

export type TopUpNetAdapterOptions = TopUpNetClientOptions;

/** TopUpNet async REST/JSON adapter behind the biller isolation boundary. */
export class TopUpNetAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = TOPUPNET_BILLER_CODE;

  private readonly client: TopUpNetClient;

  constructor(http: BillerHttpClientPort, options: TopUpNetAdapterOptions) {
    this.client = new TopUpNetClient(http, options);
  }

  async inquire(request: BillInquiryRequest): Promise<BillQuote> {
    const response = await this.client.inquire({
      serviceCode: request.serviceCode,
      subscriberIdentifier: request.subscriberIdentifier,
      inputFields: request.inputFields,
    });

    return mapInquiryResponse(request, response);
  }

  async pay(request: BillerPaymentRequest): Promise<BillerResult> {
    try {
      const response = await this.client.pay({
        paylinkReference: request.paymentRef,
        quoteId: request.quoteId,
        subscriberIdentifier: request.subscriberIdentifier,
        amountPiasters: toMinorUnits(request.amount),
        currency: request.currency,
      });

      return mapResultResponse(response);
    } catch (error) {
      return indeterminateResult(error);
    }
  }

  async queryStatus(billerReference: string): Promise<BillerResult> {
    try {
      const response = await this.client.queryStatus({
        paylinkReference: billerReference,
      });

      return mapResultResponse(response);
    } catch (error) {
      return indeterminateResult(error);
    }
  }
}
