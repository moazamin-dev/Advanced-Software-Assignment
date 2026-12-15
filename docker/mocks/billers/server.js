const http = require('http');

const name = process.env.BILLER_NAME || 'mock-biller';
const port = Number(process.env.PORT || 8080);
const delayMs = Number(process.env.RESPONSE_DELAY_MS || 0);

const sendJson = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) req.destroy();
    });
    req.on('end', () => resolve(data));
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = (req.method || 'GET').toUpperCase();

  if (delayMs > 0 && url.pathname !== '/health') {
    await new Promise((r) => setTimeout(r, delayMs));
  }

  if (method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, { status: 'ok', biller: name });
  }

  if (method === 'POST' && url.pathname === '/inquiry') {
    const raw = await readBody(req);
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = { raw }; }
    return sendJson(res, 200, {
      status: 'ok',
      biller: name,
      reference: body.reference || `INQ-${Date.now()}`,
      amount: body.amount || '0.00',
      currency: 'EGP',
    });
  }

  if (method === 'POST' && url.pathname === '/payment') {
    const raw = await readBody(req);
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = { raw }; }
    return sendJson(res, 200, {
      status: 'accepted',
      biller: name,
      billerReference: `${name.toUpperCase()}-${Date.now()}`,
      idempotencyKey: body.idempotencyKey || null,
    });
  }

  if (method === 'GET' && url.pathname === '/payment/status') {
    const ref = url.searchParams.get('reference') || 'unknown';
    return sendJson(res, 200, { status: 'completed', biller: name, reference: ref });
  }

  if (method === 'POST' && url.pathname === '/callback/ack') {
    return sendJson(res, 200, { status: 'ok' });
  }

  return sendJson(res, 404, { status: 'not_found', biller: name, path: url.pathname });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`${name} mock listening on ${port}`);
});
