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
import { AQUACO_BILLER_CODE } from './aquaco.contract';
import {
  AquaCoClientOptions,
  AquaCoSoapClient,
} from './aquaco.soap.client';
import {
  indeterminateResult,
  mapInquiryResponse,
  mapResultResponse,
} from './aquaco.xml.mapper';

export type AquaCoAdapterOptions = AquaCoClientOptions;

/** AquaCo SOAP/XML adapter behind the biller isolation boundary. */
export class AquaCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = AQUACO_BILLER_CODE;

  private readonly client: AquaCoSoapClient;

  constructor(http: BillerHttpClientPort, options: AquaCoAdapterOptions) {
    this.client = new AquaCoSoapClient(http, options);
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
