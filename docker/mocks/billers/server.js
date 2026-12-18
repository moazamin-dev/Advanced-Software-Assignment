const http = require('http');

const name = process.env.BILLER_NAME || 'mock-biller';
const port = Number(process.env.PORT || 8080);
const envDelayMs = Number(process.env.RESPONSE_DELAY_MS || 0);

// Scenario state can be changed at runtime by the E2E hard-case runner via
// POST /__control. It is process-local and never used by production code.
const scenario = { delayMs: 0, status: null };

const sendJson = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
};
const sendXml = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'text/xml; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
};
const readBody = (req) => new Promise((resolve) => {
  let data = '';
  req.on('data', (chunk) => { data += chunk; if (data.length > 1_000_000) req.destroy(); });
  req.on('end', () => resolve(data));
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const status = (value) => scenario.status ?? value;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { status: 'ok', biller: name });

  if (url.pathname === '/__control') {
    if (method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (typeof body.delayMs === 'number') scenario.delayMs = Math.max(0, body.delayMs);
      if (body.status === null || typeof body.status === 'string') scenario.status = body.status;
    }
    return sendJson(res, 200, { biller: name, ...scenario });
  }

  const delay = scenario.delayMs > 0 ? scenario.delayMs : envDelayMs;
  if (delay > 0) await sleep(delay);

  // ElectroCo REST/JSON v2
  if (name === 'electroco' && method === 'POST' && url.pathname === '/v2/bills/inquiry') {
    const body = JSON.parse((await readBody(req)) || '{}');
    return sendJson(res, 200, { quoteId: `ECO-Q-${Date.now()}`, billAmountPiasters: 12550, currency: 'EGP', expiresAt: new Date(Date.now() + 86400000).toISOString(), subscriberIdentifier: body.subscriberIdentifier });
  }
  if (name === 'electroco' && method === 'POST' && url.pathname === '/v2/bills/payment') {
    const body = JSON.parse((await readBody(req)) || '{}');
    return sendJson(res, 200, { status: status('CONFIRMED'), billerReference: `ECO-${Date.now()}`, paylinkReference: body.paylinkReference });
  }
  if (name === 'electroco' && method === 'POST' && url.pathname === '/v2/bills/status') {
    const body = JSON.parse((await readBody(req)) || '{}');
    return sendJson(res, 200, { status: status('CONFIRMED'), billerReference: `ECO-${Date.now()}`, paylinkReference: body.paylinkReference });
  }

  // AquaCo SOAP/XML (very small mock). Accepts any POST path: the real client
  // posts to /AquaCoService while docs/older configs use /wsdl.
  if (name === 'aquaco' && method === 'POST') {
    const raw = await readBody(req);
    if (raw.includes('Inquiry')) {
      return sendXml(res, 200, `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><InquiryResponse xmlns="http://aquaco.local/ws"><quoteId>AQUA-Q-${Date.now()}</quoteId><billAmountPiasters>9850</billAmountPiasters><expiresAt>${new Date(Date.now()+86400000).toISOString()}</expiresAt></InquiryResponse></soap:Body></soap:Envelope>`);
    }
    if (raw.includes('Payment')) {
      return sendXml(res, 200, `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><PaymentResponse xmlns="http://aquaco.local/ws"><status>${status('CONFIRMED')}</status><billerReference>AQUA-${Date.now()}</billerReference></PaymentResponse></soap:Body></soap:Envelope>`);
    }
    return sendXml(res, 200, `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><StatusResponse xmlns="http://aquaco.local/ws"><status>${status('CONFIRMED')}</status><billerReference>AQUA-${Date.now()}</billerReference></StatusResponse></soap:Body></soap:Envelope>`);
  }

  // TopUpNet async REST (default: accept immediately/confirm for demo; /__control can force PENDING)
  if (name === 'topupnet' && method === 'POST' && url.pathname === '/v2/topup/inquiry') {
    const body = JSON.parse((await readBody(req)) || '{}');
    const amount = String(body.inputFields?.requestedAmount ?? '50.00');
    const piasters = Math.round(Number(amount) * 100);
    return sendJson(res, 200, { quoteId: `TOP-Q-${Date.now()}`, amountMinorUnits: piasters, expiresAt: new Date(Date.now() + 86400000).toISOString() });
  }
  if (name === 'topupnet' && method === 'POST' && url.pathname === '/v2/topup/payment') {
    const body = JSON.parse((await readBody(req)) || '{}');
    const st = status('CONFIRMED');
    const tx = `TOP-${Date.now()}`;
    return sendJson(res, 200, { status: st, transactionId: tx, billerReference: tx, paylinkReference: body.paylinkReference });
  }
  if (name === 'topupnet' && method === 'POST' && url.pathname === '/v2/topup/status') {
    const body = JSON.parse((await readBody(req)) || '{}');
    const st = status('CONFIRMED');
    return sendJson(res, 200, { status: st, transactionId: `TOP-${Date.now()}`, paylinkReference: body.paylinkReference });
  }
  // legacy fallback
  if (method === 'POST' && url.pathname === '/inquiry') {
    const raw = await readBody(req);
    let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { body = { raw }; }
    return sendJson(res, 200, { status: 'ok', biller: name, reference: body.reference || `INQ-${Date.now()}`, amount: body.amount || '0.00', currency: 'EGP' });
  }
  if (method === 'POST' && url.pathname === '/payment') {
    const raw = await readBody(req);
    let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { body = { raw }; }
    return sendJson(res, 200, { status: status('accepted'), biller: name, billerReference: `${name.toUpperCase()}-${Date.now()}`, idempotencyKey: body.idempotencyKey || null });
  }
  if (method === 'GET' && url.pathname === '/payment/status') {
    const ref = url.searchParams.get('reference') || 'unknown';
    return sendJson(res, 200, { status: status('completed'), biller: name, reference: ref });
  }
  return sendJson(res, 404, { status: 'not_found', biller: name, path: url.pathname, method });
});

server.listen(port, '0.0.0.0', () => console.log(`${name} mock listening on ${port}`));
