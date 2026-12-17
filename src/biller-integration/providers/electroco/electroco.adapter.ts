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
import { ElectroCoClient, ElectroCoClientOptions } from './electroco.client';
import { ELECTROCO_BILLER_CODE } from './electroco.contract';
import {
  indeterminateResult,
  mapInquiryResponse,
  mapResultResponse,
} from './electroco.mapper';

export type ElectroCoAdapterOptions = ElectroCoClientOptions;

/** ElectroCo REST/JSON v2 adapter behind the biller isolation boundary. */
export class ElectroCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = ELECTROCO_BILLER_CODE;

  private readonly client: ElectroCoClient;

  constructor(http: BillerHttpClientPort, options: ElectroCoAdapterOptions) {
    this.client = new ElectroCoClient(http, options);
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
