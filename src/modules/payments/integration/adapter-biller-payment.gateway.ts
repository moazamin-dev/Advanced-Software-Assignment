import { Injectable } from '@nestjs/common';
import { Money } from '../../../common/money/money';
import { BillerAdapterFactory } from '../../../integrations/billers/biller-adapter.factory';
import { BillerPaymentGateway } from '../orchestration/payment-orchestration';

@Injectable()
export class AdapterBillerPaymentGateway implements BillerPaymentGateway {
  constructor(private readonly factory: BillerAdapterFactory) {}

  async pay(input: {
    paymentRef: string;
    billerCode: string;
    subscriberIdentifier: string;
    principal: Money;
  }) {
    return this.factory.getAdapter(input.billerCode).pay({
      paymentRef: input.paymentRef,
      billerCode: input.billerCode,
      subscriberIdentifier: input.subscriberIdentifier,
      principal: input.principal,
    });
  }
}
