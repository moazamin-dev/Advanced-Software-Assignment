import { Money } from '../../common/money/money';
import { BillerAdapter, BillerInquiryRequest, BillerInquiryResult } from './biller-adapter.interface';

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

type StubHandler = (request: BillerInquiryRequest) => BillerInquiryResult | Promise<BillerInquiryResult>;

/**
 * Phase 1 stub adapter. Real protocol clients (REST/JSON, SOAP/XML, async REST, CSV batch)
 * will replace/extend this behind the same BillerAdapter interface.
 */
export class StubBillerAdapter implements BillerAdapter {
  constructor(
    public readonly billerCode: string,
    private readonly handler: StubHandler,
  ) {}

  async inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    return this.handler(request);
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

export function createNetCoStubAdapter(): BillerAdapter {
  // Real: NetCo daily CSV batch. Stub supports inquiry/quote flow.
  return new StubBillerAdapter('NETCO', (req) => {
    if (!/^[A-Za-z0-9_-]{4,20}$/.test(req.subscriberIdentifier)) throw new InvalidSubscriberError();
    const amount = req.requestedAmount ?? '200.00';
    return {
      subscriberIdentifier: req.subscriberIdentifier,
      billAmount: Money.parse(amount).roundToCents(),
      currency: 'EGP',
      billerReference: `NET-${req.subscriberIdentifier}`,
    };
  });
}
