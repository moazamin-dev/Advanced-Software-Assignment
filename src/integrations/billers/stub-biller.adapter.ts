import { Money } from '../../common/money/money';
import {
  BillerAdapter,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPaymentRequest,
  BillerPaymentResult,
  BillerStatusRequest,
} from './biller-adapter.interface';

export class BillerUnavailableError extends Error {
  constructor(billerCode: string) {
    super(`Biller unavailable: ${billerCode}`);
    this.name = 'BillerUnavailableError';
  }
}

export class InvalidSubscriberError extends Error {
  constructor() {
    super('Invalid subscriber/account identifier');
    this.name = 'InvalidSubscriberError';
  }
}

export class BillerOperationNotSupportedError extends Error {
  constructor(billerCode: string, operation: string) {
    super(`${operation} is not supported by biller ${billerCode}`);
    this.name = 'BillerOperationNotSupportedError';
  }
}

type StubHandler = (request: BillerInquiryRequest) => BillerInquiryResult | Promise<BillerInquiryResult>;
type StubPayHandler = (request: BillerPaymentRequest) => BillerPaymentResult | Promise<BillerPaymentResult>;
type StubStatusHandler = (request: BillerStatusRequest) => BillerPaymentResult | Promise<BillerPaymentResult>;

function defaultPay(request: BillerPaymentRequest): BillerPaymentResult {
  return {
    outcome: 'SUCCESS',
    billerReference: `PAY-${request.billerCode}-${request.paymentRef}`,
    rawResponse: 'stub success',
  };
}

function defaultStatus(request: BillerStatusRequest): BillerPaymentResult {
  return {
    outcome: 'SUCCESS',
    billerReference: request.billerReference ?? `STATUS-${request.billerCode}-${request.paymentRef}`,
    rawResponse: 'stub status confirmed',
  };
}

/**
 * Phase 1/28 stub adapter. Real protocol clients (REST/JSON, SOAP/XML, async REST, CSV batch)
 * replace/extend this behind the same BillerAdapter interface.
 */
export class StubBillerAdapter implements BillerAdapter {
  constructor(
    public readonly billerCode: string,
    private readonly handler: StubHandler,
    private readonly payHandler: StubPayHandler = defaultPay,
    private readonly statusHandler: StubStatusHandler = defaultStatus,
  ) {}

  async inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    return this.handler(request);
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    return this.payHandler(request);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerPaymentResult> {
    return this.statusHandler(request);
  }
}

export function createElectroCoStubAdapter(): BillerAdapter {
  // Real: ElectroCo v2 signed REST/JSON (piasters). Stub returns deterministic amount for known subscribers.
  return new StubBillerAdapter('ELECTROCO', (req) => {
    if (!/^[0-9]{8,16}$/.test(req.subscriberIdentifier)) throw new InvalidSubscriberError();
    return {
      subscriberIdentifier: req.subscriberIdentifier,
      billAmount: Money.parse('100.00'),
      currency: 'EGP',
      billerReference: `ECO-${req.subscriberIdentifier}`,
    };
  });
}

export function createAquaCoStubAdapter(): BillerAdapter {
  // Real: AquaCo SOAP-style XML. Stub behind same interface.
  return new StubBillerAdapter('AQUACO', (req) => {
    if (!/^[0-9]{6,16}$/.test(req.subscriberIdentifier)) throw new InvalidSubscriberError();
    return {
      subscriberIdentifier: req.subscriberIdentifier,
      billAmount: Money.parse('340.00'),
      currency: 'EGP',
      billerReference: `AQUA-${req.subscriberIdentifier}`,
    };
  });
}

export function createTopUpNetStubAdapter(): BillerAdapter {
  // Real: TopUpNet async REST/JSON + HMAC callbacks. Inquiry uses requested top-up amount.
  return new StubBillerAdapter('TOPUPNET', (req) => {
    if (!/^01[0-9]{9}$/.test(req.subscriberIdentifier)) throw new InvalidSubscriberError();
    if (!req.requestedAmount) throw new Error('requestedAmount is required for TopUpNet inquiry');
    return {
      subscriberIdentifier: req.subscriberIdentifier,
      billAmount: Money.parse(req.requestedAmount).roundToCents(),
      currency: 'EGP',
      billerReference: `TOP-${req.subscriberIdentifier}`,
    };
  });
}

/**
 * Demo fallback for a catalog biller that has no dedicated integration adapter
 * yet. It uses the requested amount (or 200.00) as the bill amount so an admin
 * can add a company through the catalog and exercise the flow immediately.
 * A real deployment replaces this with that biller's integration.
 */
export function createGenericStubAdapter(billerCode: string): BillerAdapter {
  return new StubBillerAdapter(billerCode, (req) => {
    if (!req.subscriberIdentifier) throw new InvalidSubscriberError();
    const amount = req.requestedAmount
      ? Money.parse(req.requestedAmount).roundToCents()
      : Money.parse('200.00');
    return {
      subscriberIdentifier: req.subscriberIdentifier,
      billAmount: amount,
      currency: 'EGP',
      billerReference: `${billerCode}-${req.subscriberIdentifier}`,
    };
  });
}

export function createNetCoStubAdapter(): BillerAdapter {
  // Real: NetCo daily CSV batch. Inquiry/quote only; payment stays FundsHeld until CSV upload.
  const rejectLiveOperation = (operation: string): never => {
    throw new BillerOperationNotSupportedError('NETCO', operation);
  };
  return new StubBillerAdapter(
    'NETCO',
    (req) => {
      if (!/^[A-Za-z0-9_-]{4,20}$/.test(req.subscriberIdentifier)) throw new InvalidSubscriberError();
      const amount = req.requestedAmount ?? '200.00';
      return {
        subscriberIdentifier: req.subscriberIdentifier,
        billAmount: Money.parse(amount).roundToCents(),
        currency: 'EGP',
        billerReference: `NET-${req.subscriberIdentifier}`,
      };
    },
    () => rejectLiveOperation('pay'),
    () => rejectLiveOperation('queryStatus'),
  );
}
