import { BillerHttpClientPort } from '../../shared/http/biller-http.types';
import {
  buildSoapEnvelope,
  parseSoapEnvelope,
} from '../../shared/xml/soap-envelope';
import {
  AQUACO_NAMESPACE,
  AQUACO_SOAP_PATH,
  AquaCoInquiryRequest,
  AquaCoPaymentRequest,
  AquaCoStatusRequest,
} from './aquaco.contract';
import {
  buildInquiryBody,
  buildPaymentBody,
  buildStatusBody,
} from './aquaco.xml.mapper';

export interface AquaCoClientOptions {
  readonly baseUrl: string;
}

function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** SOAP/XML transport for AquaCo: one signed-envelope-style call per operation. */
export class AquaCoSoapClient {
  constructor(
    private readonly http: BillerHttpClientPort,
    private readonly options: AquaCoClientOptions,
  ) {}

  inquire(payload: AquaCoInquiryRequest): Promise<unknown> {
    return this.call('Inquiry', buildInquiryBody(payload));
  }

  pay(payload: AquaCoPaymentRequest): Promise<unknown> {
    return this.call('Payment', buildPaymentBody(payload));
  }

  queryStatus(payload: AquaCoStatusRequest): Promise<unknown> {
    return this.call('Status', buildStatusBody(payload));
  }

  private async call(operation: string, bodyXml: string): Promise<unknown> {
    const envelope = buildSoapEnvelope(
      `<aqua:${operation} xmlns:aqua="${AQUACO_NAMESPACE}">${bodyXml}</aqua:${operation}>`,
    );

    const response = await this.http.request({
      url: joinUrl(this.options.baseUrl, AQUACO_SOAP_PATH),
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: `"${AQUACO_NAMESPACE}/${operation}"`,
      },
      body: envelope,
    });

    return parseSoapEnvelope(response.body);
  }
}
