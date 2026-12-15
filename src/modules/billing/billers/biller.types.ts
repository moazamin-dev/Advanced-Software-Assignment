export type BillerType = 'LIVE' | 'BATCH';
export type FeeStrategyType = 'FIXED' | 'PERCENTAGE' | 'TIERED';

export interface InputFieldDefinition {
  name: string;
  label: string;
  dataType: string;
  required: boolean;
  validationRegex?: string;
}

export interface BillerServiceDefinition {
  serviceCode: string;
  name: string;
  active: boolean;
}

export interface BillerDefinition {
  code: string;
  name: string;
  billerType: BillerType;
  active: boolean;
  feeStrategyType: FeeStrategyType;
  feeConfig: Record<string, string>;
  services: BillerServiceDefinition[];
  inputFields: InputFieldDefinition[];
}
