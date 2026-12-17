import { XMLParser, XMLValidator } from 'fast-xml-parser';

/** SOAP 1.1 envelope namespace. */
export const SOAP_1_1_NAMESPACE =
  'http://schemas.xmlsoap.org/soap/envelope/';
/** SOAP 1.2 envelope namespace. */
export const SOAP_1_2_NAMESPACE = 'http://www.w3.org/2003/05/soap-envelope';

export type SoapVersion = '1.1' | '1.2';

export interface SoapEnvelopeOptions {
  readonly version?: SoapVersion;
  /** Raw XML placed inside the optional SOAP Header. */
  readonly headerXml?: string;
}

/** Raised when the envelope is not well-formed SOAP. */
export class SoapParseError extends Error {
  constructor(
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when the biller answers with a SOAP Fault. */
export class SoapFaultError extends Error {
  constructor(
    readonly faultCode?: string,
    readonly faultString?: string,
    readonly detail?: unknown,
  ) {
    super(
      `SOAP fault${faultCode ? ` ${faultCode}` : ''}${
        faultString ? `: ${faultString}` : ''
      }`,
    );
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Escapes the five XML special characters in a text value. */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => XML_ESCAPES[character]);
}

/** Builds a SOAP 1.1 (default) or SOAP 1.2 envelope around raw Body XML. */
export function buildSoapEnvelope(
  bodyXml: string,
  options: SoapEnvelopeOptions = {},
): string {
  const namespace =
    options.version === '1.2' ? SOAP_1_2_NAMESPACE : SOAP_1_1_NAMESPACE;
  const header = options.headerXml
    ? `<soap:Header>${options.headerXml}</soap:Header>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="${namespace}">${header}<soap:Body>${bodyXml}</soap:Body></soap:Envelope>`;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  parseAttributeValue: false,
  // Never expand entities (XXE / billion laughs protection).
  processEntities: false,
  removeNSPrefix: true,
  trimValues: true,
});

/**
 * Validates and parses a SOAP envelope, returning the single Body element.
 * Tag values stay strings and entities are not expanded. SOAP Faults and
 * malformed envelopes are rejected with typed errors.
 */
export function parseSoapEnvelope(xml: string): Record<string, unknown> {
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new SoapParseError(
      'Malformed SOAP XML',
      validation && typeof validation === 'object' ? validation.err : undefined,
    );
  }

  let parsed: unknown;
  try {
    parsed = parser.parse(xml) as unknown;
  } catch (error) {
    throw new SoapParseError('Malformed SOAP XML', error);
  }

  const document = isRecord(parsed) ? parsed : {};
  const envelope = document.Envelope;
  if (!isRecord(envelope)) {
    throw new SoapParseError('SOAP envelope is missing');
  }

  const body = envelope.Body;
  if (!isRecord(body)) {
    throw new SoapParseError('SOAP envelope is missing Body');
  }

  if ('Fault' in body) {
    throw mapFault(body.Fault);
  }

  const entries = Object.entries(body);
  if (entries.length !== 1) {
    throw new SoapParseError(
      'SOAP Body must contain exactly one element',
    );
  }

  const [name, value] = entries[0];
  return { [name]: value };
}

function mapFault(fault: unknown): SoapFaultError {
  const record = isRecord(fault) ? fault : {};
  const faultCode =
    readText(record.faultcode) ?? nestedText(record.Code, 'Value');
  const faultString =
    readText(record.faultstring) ?? nestedText(record.Reason, 'Text');

  return new SoapFaultError(faultCode, faultString, record.detail);
}

function nestedText(value: unknown, key: string): string | undefined {
  return isRecord(value) ? readText(value[key]) : undefined;
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
