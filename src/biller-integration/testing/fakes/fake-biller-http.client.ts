import {
  BillerHttpClientPort,
  BillerHttpRequest,
  BillerHttpResponse,
} from '../../shared/http/biller-http.types';

export type FakeBillerHttpReply =
  | BillerHttpResponse
  | Error
  | ((
      request: BillerHttpRequest,
    ) => BillerHttpResponse | Error | Promise<BillerHttpResponse>);

/** Scriptable HTTP client for adapter tests: records calls, replays replies. */
export class FakeBillerHttpClient implements BillerHttpClientPort {
  readonly requests: BillerHttpRequest[] = [];
  private readonly replies: FakeBillerHttpReply[];

  constructor(replies: readonly FakeBillerHttpReply[] = []) {
    this.replies = [...replies];
  }

  enqueue(reply: FakeBillerHttpReply): this {
    this.replies.push(reply);
    return this;
  }

  async request(request: BillerHttpRequest): Promise<BillerHttpResponse> {
    this.requests.push(request);

    const reply = this.replies.shift();
    if (reply === undefined) {
      throw new Error(`No fake HTTP reply queued for ${request.url}`);
    }
    if (reply instanceof Error) {
      throw reply;
    }
    if (typeof reply === 'function') {
      const result = await reply(request);
      if (result instanceof Error) {
        throw result;
      }
      return result;
    }

    return reply;
  }
}
