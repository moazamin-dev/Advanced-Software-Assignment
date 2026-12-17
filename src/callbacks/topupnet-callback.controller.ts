import {
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  InvalidTopUpNetSignatureError,
  TopUpNetCallbackResult,
  UnknownTopUpNetCallbackReferenceError,
} from './topupnet-callback.contract';
import { TopUpNetCallbackService } from './topupnet-callback.service';

/** Raw request shape needed to verify the signature over the exact body. */
export interface TopUpNetCallbackRequest {
  readonly rawBody?: string | Buffer;
  readonly body?: unknown;
  readonly headers: Readonly<
    Record<string, string | string[] | undefined>
  >;
}

@Controller('webhooks/billers/topupnet')
export class TopUpNetCallbackController {
  constructor(private readonly service: TopUpNetCallbackService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async handle(
    @Req() request: TopUpNetCallbackRequest,
  ): Promise<TopUpNetCallbackResult> {
    const rawBody = Buffer.isBuffer(request.rawBody)
      ? request.rawBody.toString('utf8')
      : request.rawBody;
    if (typeof rawBody !== 'string') {
      throw new UnauthorizedException('Missing raw callback body');
    }

    const header =
      request.headers['x-signature'] ?? request.headers['X-Signature'];
    const signature = Array.isArray(header) ? header[0] : header;

    try {
      return await this.service.handle({
        rawBody,
        signature,
        body: request.body,
      });
    } catch (error) {
      if (error instanceof InvalidTopUpNetSignatureError) {
        throw new UnauthorizedException('Invalid TopUpNet signature');
      }
      if (error instanceof UnknownTopUpNetCallbackReferenceError) {
        throw new NotFoundException('Unknown PayLink reference');
      }
      throw error;
    }
  }
}
