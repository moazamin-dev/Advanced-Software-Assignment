import { BillerHttpClientPort } from '../../shared/http/biller-http.types';
import {
  TOPUPNET_PATHS,
  TopUpNetInquiryRequest,
  TopUpNetPaymentRequest,
  TopUpNetResponseError,
  TopUpNetStatusRequest,
} from './topupnet.contract';

export interface TopUpNetClientOptions {
  readonly baseUrl: string;
}

function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Async REST/JSON transport for TopUpNet: one POST per operation. */
export class TopUpNetClient {
  constructor(
    private readonly http: BillerHttpClientPort,
    private readonly options: TopUpNetClientOptions,
  ) {}

  inquire(payload: TopUpNetInquiryRequest): Promise<unknown> {
    return this.post(TOPUPNET_PATHS.inquiry, payload);
  }

  pay(payload: TopUpNetPaymentRequest): Promise<unknown> {
    return this.post(TOPUPNET_PATHS.payment, payload);
  }

  queryStatus(payload: TopUpNetStatusRequest): Promise<unknown> {
    return this.post(TOPUPNET_PATHS.status, payload);
  }

  private async post(path: string, payload: object): Promise<unknown> {
    const response = await this.http.request({
      url: joinUrl(this.options.baseUrl, path),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new TopUpNetResponseError(
        'TopUpNet returned malformed JSON',
        response.body,
      );
    }
  }
}
