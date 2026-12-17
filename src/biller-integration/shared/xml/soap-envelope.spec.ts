import {
  buildSoapEnvelope,
  escapeXml,
  parseSoapEnvelope,
  SOAP_1_1_NAMESPACE,
  SOAP_1_2_NAMESPACE,
  SoapFaultError,
  SoapParseError,
} from './soap-envelope';

function captureError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('SOAP envelope', () => {
  it('builds a SOAP 1.1 envelope with the Body content', () => {
    const xml = buildSoapEnvelope('<Ping>ok</Ping>');

    expect(xml).toContain(`xmlns:soap="${SOAP_1_1_NAMESPACE}"`);
    expect(xml).toContain('<soap:Body><Ping>ok</Ping></soap:Body>');
  });

  it('builds a SOAP 1.2 envelope when requested', () => {
    const xml = buildSoapEnvelope('<Ping/>', { version: '1.2' });

    expect(xml).toContain(`xmlns:soap="${SOAP_1_2_NAMESPACE}"`);
  });

  it('escapes XML special characters in values', () => {
    expect(escapeXml(`A & B < C > "D" 'E'`)).toBe(
      'A &amp; B &lt; C &gt; &quot;D&quot; &apos;E&apos;',
    );
  });

  it('parses Body content while keeping tag values as strings', () => {
    const parsed = parseSoapEnvelope(
      buildSoapEnvelope(
        '<InquiryResponse><amount>100.00</amount><count>2</count></InquiryResponse>',
      ),
    );

    expect(parsed).toEqual({
      InquiryResponse: { amount: '100.00', count: '2' },
    });
  });

  it('does not expand entities while parsing', () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "EXPANDED">]><soap:Envelope xmlns:soap="${SOAP_1_1_NAMESPACE}"><soap:Body><Payload>&xxe;</Payload></soap:Body></soap:Envelope>`;

    const parsed = parseSoapEnvelope(xml) as { Payload: string };

    expect(parsed.Payload).toBe('&xxe;');
    expect(parsed.Payload).not.toBe('EXPANDED');
  });

  it('rejects malformed XML', () => {
    expect(() =>
      parseSoapEnvelope(
        '<soap:Envelope><soap:Body><broken></soap:Body>',
      ),
    ).toThrow(SoapParseError);
  });

  it('rejects a SOAP 1.1 fault with its code and message', () => {
    const fault = captureError(() =>
      parseSoapEnvelope(
        buildSoapEnvelope(
          '<soap:Fault><faultcode>soap:Client</faultcode><faultstring>Invalid meter</faultstring></soap:Fault>',
        ),
      ),
    );

    expect(fault).toBeInstanceOf(SoapFaultError);
    expect(fault).toMatchObject({
      faultCode: 'soap:Client',
      faultString: 'Invalid meter',
    });
  });

  it('rejects a SOAP 1.2 fault with its code and reason', () => {
    const fault = captureError(() =>
      parseSoapEnvelope(
        buildSoapEnvelope(
          '<soap:Fault><soap:Code><soap:Value>soap:Sender</soap:Value></soap:Code><soap:Reason><soap:Text>Bad request</soap:Text></soap:Reason></soap:Fault>',
          { version: '1.2' },
        ),
      ),
    );

    expect(fault).toBeInstanceOf(SoapFaultError);
    expect(fault).toMatchObject({
      faultCode: 'soap:Sender',
      faultString: 'Bad request',
    });
  });

  it('rejects an envelope without a Body', () => {
    expect(() =>
      parseSoapEnvelope(
        `<soap:Envelope xmlns:soap="${SOAP_1_1_NAMESPACE}"></soap:Envelope>`,
      ),
    ).toThrow(SoapParseError);
  });
});
