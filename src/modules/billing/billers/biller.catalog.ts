import { BillerDefinition } from './biller.types';

/** Phase 1 seed catalog (matches requirements / seed data). Runtime-editable copy will come from DB in Phase B/C. */
export const DEFAULT_BILLERS: BillerDefinition[] = [
  {
    code: 'ELECTROCO',
    name: 'ElectroCo',
    billerType: 'LIVE',
    active: true,
    feeStrategyType: 'FIXED',
    feeConfig: { fee: '2.50' },
    services: [{ serviceCode: 'ELECTRICITY', name: 'Electricity', active: true }],
    inputFields: [
      {
        name: 'subscriberNumber',
        label: 'Subscriber Number',
        dataType: 'string',
        required: true,
        validationRegex: '^[0-9]{8,16}$',
      },
    ],
  },
  {
    code: 'AQUACO',
    name: 'AquaCo',
    billerType: 'LIVE',
    active: true,
    feeStrategyType: 'FIXED',
    feeConfig: { fee: '2.50' },
    services: [{ serviceCode: 'WATER', name: 'Water', active: true }],
    inputFields: [
      {
        name: 'accountNumber',
        label: 'Account Number',
        dataType: 'string',
        required: true,
        validationRegex: '^[0-9]{6,16}$',
      },
    ],
  },
  {
    code: 'TOPUPNET',
    name: 'TopUpNet',
    billerType: 'LIVE',
    active: true,
    feeStrategyType: 'PERCENTAGE',
    feeConfig: { rate: '0.015', minimumFee: '1.00' },
    services: [{ serviceCode: 'MOBILE_TOPUP', name: 'Mobile Top-up', active: true }],
    inputFields: [
      {
        name: 'mobileNumber',
        label: 'Mobile Number',
        dataType: 'string',
        required: true,
        validationRegex: '^01[0-9]{9}$',
      },
    ],
  },
  {
    code: 'NETCO',
    name: 'NetCo',
    billerType: 'BATCH',
    active: true,
    feeStrategyType: 'TIERED',
    feeConfig: { tier1Fee: '2.00', tier2Fee: '4.00', threshold: '200.00' },
    services: [{ serviceCode: 'INTERNET', name: 'Internet', active: true }],
    inputFields: [
      {
        name: 'customerId',
        label: 'Customer ID',
        dataType: 'string',
        required: true,
        validationRegex: '^[A-Za-z0-9_-]{4,20}$',
      },
    ],
  },
];

export function listActiveBillers(billers: BillerDefinition[] = DEFAULT_BILLERS): BillerDefinition[] {
  return billers.filter((b) => b.active);
}

export function findBillerByCode(code: string, billers: BillerDefinition[] = DEFAULT_BILLERS): BillerDefinition | undefined {
  return billers.find((b) => b.code === code);
}

export function validateSubscriberInput(biller: BillerDefinition, payload: Record<string, unknown>): void {
  for (const field of biller.inputFields) {
    const value = payload[field.name];
    if (field.required && (value === undefined || value === null || String(value).trim() === '')) {
      throw new Error(`Missing required field: ${field.name}`);
    }
    if (value !== undefined && value !== null && field.validationRegex) {
      const re = new RegExp(field.validationRegex);
      if (!re.test(String(value))) {
        throw new Error(`Invalid field format: ${field.name}`);
      }
    }
  }
}
