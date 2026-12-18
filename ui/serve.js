#!/usr/bin/env node
'use strict';

/**
 * Zero-dependency static server for the PayLink demo UI.
 * Serves only files inside ui/ on localhost. The API base URL is configured in
 * ui/config.js (or the login screen) and defaults to http://localhost:3000.
 *
 * Also exposes a demo-only simulator endpoint, POST /__sim/callback, used by the
 * separate Company Portal page (company.html, also served at /company): it signs
 * a TopUpNet outcome callback (HMAC-SHA256 X-Signature) with
 * BILLER_CALLBACK_HMAC_SECRET read server-side and forwards it to the local
 * API's POST /callbacks/topupnet. Not for production use.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const ENV_PATH = path.resolve(ROOT, '..', '.env');
const LOCAL_API = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const PORT = Number(process.env.UI_PORT || process.env.PORT || 5173);
const HOST = process.env.UI_HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// ---------------------------------------------------------------------------
// Demo-only biller simulator (Company Portal).
// Lets the user play the biller's back office: it signs and posts a TopUpNet
// outcome callback (POST /callbacks/topupnet, HMAC-SHA256 X-Signature) to the
// local PayLink API so an UNKNOWN payment can be accepted or declined.
// The HMAC secret is read here, server-side, from the environment or the repo
// .env — it is never sent to the browser. Nothing is stored by this endpoint.
// ---------------------------------------------------------------------------
function cleanEnvValue(value) {
  let s = String(value || '').trim();
  if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) {
    s = s.slice(1, -1);
  }
  // Unquoted trailing " # comment" (same as docker compose env_file handling).
  return s.replace(/\s+#.*$/, '').trim();
}

function readCallbackSecret() {
  const fromEnv = cleanEnvValue(process.env.BILLER_CALLBACK_HMAC_SECRET);
  if (fromEnv) return fromEnv;
  try {
    const lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
    const line = lines.find((l) => /^\s*BILLER_CALLBACK_HMAC_SECRET\s*=/.test(l));
    if (line) return cleanEnvValue(line.slice(line.indexOf('=') + 1));
  } catch {
    /* no .env */
  }
  return '';
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readRequestBody(req, limit) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > limit) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

async function handleSimulatorCallback(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Method Not Allowed' }));
    return;
  }
  let input;
  try {
    input = JSON.parse((await readRequestBody(req, 16 * 1024)) || '{}');
  } catch (err) {
    sendJson(res, 400, { ok: false, error: 'Invalid request body: ' + (err && err.message ? err.message : String(err)) });
    return;
  }
  const paymentRef = String(input.paymentRef || '').trim();
  const action = String(input.action || '').toUpperCase();
  const billerReference = String(input.billerReference || '').trim();
  const base = String(input.apiBase || 'http://localhost:3000').trim().replace(/\/+$/, '');

  if (!paymentRef || paymentRef.length > 128) {
    sendJson(res, 400, { ok: false, error: 'paymentRef is required (1–128 characters).' });
    return;
  }
  if (action !== 'CONFIRM' && action !== 'DECLINE') {
    sendJson(res, 400, { ok: false, error: 'action must be CONFIRM or DECLINE.' });
    return;
  }
  if (billerReference.length > 128) {
    sendJson(res, 400, { ok: false, error: 'billerReference must be at most 128 characters.' });
    return;
  }
  if (!LOCAL_API.test(base)) {
    sendJson(res, 400, { ok: false, error: 'apiBase must be a local http(s)://localhost or http(s)://127.0.0.1 URL.' });
    return;
  }

  const secret = readCallbackSecret();
  if (!secret) {
    sendJson(res, 500, { ok: false, error: 'BILLER_CALLBACK_HMAC_SECRET was not found in the environment or the repo .env file, so the callback cannot be signed.' });
    return;
  }

  const payload = { paylinkReference: paymentRef, status: action === 'CONFIRM' ? 'CONFIRMED' : 'REFUSED' };
  if (billerReference) payload.billerReference = billerReference;
  if (action === 'DECLINE') payload.failureReason = 'declined by biller (company portal simulator)';
  const raw = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(base + '/callbacks/topupnet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': signature },
      body: raw,
      signal: controller.signal,
    });
    const text = await upstream.text();
    let body = text;
    try { body = text ? JSON.parse(text) : null; } catch { /* keep raw text */ }
    sendJson(res, 200, {
      ok: upstream.ok,
      status: upstream.status,
      body,
      sent: { paylinkReference: payload.paylinkReference, status: payload.status },
    });
  } catch (err) {
    const msg = err && err.name === 'AbortError' ? 'request timed out' : (err && err.message ? err.message : String(err));
    sendJson(res, 502, { ok: false, status: 0, error: 'Could not reach the PayLink API at ' + base + ' — ' + msg + '. Is the API running?' });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer((req, res) => {
  try {
    const rawPath = (req.url || '/').split('?')[0];
    if (rawPath === '/__sim/callback') {
      handleSimulatorCallback(req, res).catch(() => {
        try { sendJson(res, 500, { ok: false, error: 'Simulator error' }); } catch { /* response already sent */ }
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const requestUrl = new URL(req.url || '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/company' || pathname === '/company/') pathname = '/company.html';

    const filePath = path.resolve(ROOT, `.${pathname}`);
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Start with another port, e.g. UI_PORT=5174 npm run ui`);
  } else {
    console.error(`UI server failed to start: ${err.message}`);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`PayLink UI: http://localhost:${PORT} (bound to ${HOST})`);
  console.log('API base URL: edit ui/config.js or use the API base field on the login/account screen.');
  console.log('Default API: http://localhost:3000');
  console.log('Company Portal (separate page): http://localhost:' + PORT + '/company.html (or /company)');
  console.log('Demo biller simulator: POST /__sim/callback (signed TopUpNet outcome callback, used by the Company Portal page).');
  if (!readCallbackSecret()) console.warn('Warning: BILLER_CALLBACK_HMAC_SECRET not found — the Company Portal simulator will not be able to sign callbacks.');
});
