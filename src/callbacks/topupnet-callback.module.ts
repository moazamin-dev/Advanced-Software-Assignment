import { DynamicModule, Module } from '@nestjs/common';
import { PaymentEventPublisher } from '../payments/payment.events';
import { PaymentRepository } from '../payments/payment.repository';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { BillerCallbackRepository } from './biller-callback.repository';
import { TopUpNetCallbackController } from './topupnet-callback.controller';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { TopUpNetCallbackSignatureService } from './topupnet-callback-signature.service';

export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
export const BILLER_CALLBACK_REPOSITORY = Symbol(
  'BILLER_CALLBACK_REPOSITORY',
);

export interface TopUpNetCallbackModuleOptions {
  readonly paymentRepository: PaymentRepository;
  readonly callbackRepository: BillerCallbackRepository;
  readonly hmacSecret: string;
  readonly events?: PaymentEventPublisher;
  readonly now?: () => Date;
}

@Module({})
export class TopUpNetCallbackModule {
  static forRoot(
    options: TopUpNetCallbackModuleOptions,
  ): DynamicModule {
    return {
      module: TopUpNetCallbackModule,
      controllers: [TopUpNetCallbackController],
      providers: [
        {
          provide: PAYMENT_REPOSITORY,
          useValue: options.paymentRepository,
        },
        {
          provide: BILLER_CALLBACK_REPOSITORY,
          useValue: options.callbackRepository,
        },
        {
          provide: TopUpNetCallbackSignatureService,
          useFactory: () =>
            new TopUpNetCallbackSignatureService(options.hmacSecret),
        },
        {
          provide: PaymentTransitionService,
          useFactory: (paymentRepository: PaymentRepository) =>
            new PaymentTransitionService({
              repository: paymentRepository,
              events: options.events,
              now: options.now,
            }),
          inject: [PAYMENT_REPOSITORY],
        },
        {
          provide: TopUpNetCallbackService,
          useFactory: (
            signatureService: TopUpNetCallbackSignatureService,
            paymentRepository: PaymentRepository,
            transitionService: PaymentTransitionService,
            callbackRepository: BillerCallbackRepository,
          ) =>
            new TopUpNetCallbackService(
              signatureService,
              paymentRepository,
              transitionService,
              callbackRepository,
              options.now,
            ),
          inject: [
            TopUpNetCallbackSignatureService,
            PAYMENT_REPOSITORY,
            PaymentTransitionService,
            BILLER_CALLBACK_REPOSITORY,
          ],
        },
      ],
      exports: [
        TopUpNetCallbackService,
        TopUpNetCallbackSignatureService,
      ],
    };
  }
}
