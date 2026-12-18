const http = require('http');

// Minimal SMS gateway used by the full-stack notification hard case. Failure
// mode and delivery log are process-local test controls, never production state.
const port = Number(process.env.PORT || 8080);
const state = { fail: false, messages: [] };

const sendJson = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
};

const readBody = (req) => new Promise((resolve) => {
  let data = '';
  req.on('data', (chunk) => { data += chunk; if (data.length > 1_000_000) req.destroy(); });
  req.on('end', () => resolve(data));
});

http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, { status: 'ok', service: 'mock-sms', fail: state.fail });
  }

  if (url.pathname === '/__control') {
    if (method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      if (typeof body.fail === 'boolean') state.fail = body.fail;
      if (body.reset === true) state.messages = [];
    }
    return sendJson(res, 200, { fail: state.fail, count: state.messages.length });
  }

  if (method === 'GET' && url.pathname === '/messages') {
    return sendJson(res, 200, { count: state.messages.length, messages: state.messages });
  }

  if (method === 'POST' && url.pathname === '/sms') {
    const raw = await readBody(req);
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = { raw }; }
    state.messages.push({ at: new Date().toISOString(), ...body });
    if (state.fail) return sendJson(res, 503, { status: 'outage' });
    return sendJson(res, 200, { status: 'sent' });
  }

  return sendJson(res, 404, { status: 'not_found', path: url.pathname });
}).listen(port, '0.0.0.0', () => console.log(`mock-sms listening on ${port}`));
