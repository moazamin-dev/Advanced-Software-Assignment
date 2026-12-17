import { BillerHttpClientPort } from '../../shared/http/biller-http.types';
import { signHmacSha256 } from '../../shared/signing/hmac-signature';
import {
  ELECTROCO_PATHS,
  ElectroCoInquiryRequest,
  ElectroCoPaymentRequest,
  ElectroCoResponseError,
  ElectroCoStatusRequest,
} from './electroco.contract';

export interface ElectroCoClientOptions {
  readonly baseUrl: string;
  readonly hmacSecret: string;
  readonly now?: () => Date;
}

function joinUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Signed ElectroCo v2 transport. Each call signs the canonical string
 * `timestamp.method.path.body` with HMAC-SHA256 and sends it once.
 */
export class ElectroCoClient {
  private readonly now: () => Date;

  constructor(
    private readonly http: BillerHttpClientPort,
    private readonly options: ElectroCoClientOptions,
  ) {
    this.now = options.now ?? (() => new Date());
  }

  inquire(payload: ElectroCoInquiryRequest): Promise<unknown> {
    return this.post(ELECTROCO_PATHS.inquiry, payload);
  }

  pay(payload: ElectroCoPaymentRequest): Promise<unknown> {
    return this.post(ELECTROCO_PATHS.payment, payload);
  }

  queryStatus(payload: ElectroCoStatusRequest): Promise<unknown> {
    return this.post(ELECTROCO_PATHS.status, payload);
  }

  private async post(path: string, payload: object): Promise<unknown> {
    const method = 'POST';
    const body = JSON.stringify(payload);
    const timestamp = String(Math.floor(this.now().getTime() / 1000));
    const canonical = `${timestamp}.${method}.${path}.${body}`;
    const signature = signHmacSha256(canonical, this.options.hmacSecret);

    const response = await this.http.request({
      url: joinUrl(this.options.baseUrl, path),
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-ElectroCo-Timestamp': timestamp,
        'X-ElectroCo-Signature': signature,
      },
      body,
    });

    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new ElectroCoResponseError(
        'ElectroCo returned malformed JSON',
        response.body,
      );
    }
  }
}
