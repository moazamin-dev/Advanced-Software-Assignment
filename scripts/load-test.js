#!/usr/bin/env node
/*
 * Dependency-free load/perf test against a running PayLink API.
 *
 *   E2E_BASE_URL=http://127.0.0.1:3000 LOAD_VUS=10 \
 *     LOAD_DURATION_SECONDS=30 node scripts/load-test.js
 *
 * Measures health, authenticated wallet reads and quote creation. Set
 * LOAD_PAYMENTS=true to include real quote-to-payment writes (use a short run;
 * each payment holds real wallet funds). Results land in
 * docs/load-test-results.json and the process exits non-zero on threshold
 * breaches.
 */
const fs = require('fs');

const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const vus = Math.max(1, Number(process.env.LOAD_VUS || 10));
const durationMs = Math.max(1000, Number(process.env.LOAD_DURATION_SECONDS || 30) * 1000);
const rampMs = Math.max(0, Number(process.env.LOAD_RAMP_SECONDS || 5) * 1000);
const withPayments = process.env.LOAD_PAYMENTS === 'true';
const thresholds = {
  p95Ms: Number(process.env.LOAD_P95_LIMIT_MS || 1200),
  errorRatePct: Number(process.env.LOAD_ERROR_LIMIT_PCT || 1),
};

const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const mobile = () => {
  const digit = ['1', '2', '5'][Math.floor(Math.random() * 3)];
  return `01${digit}${String(Date.now()).slice(-8)}`;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const h = { ...headers };
  const payload = body === undefined ? undefined : JSON.stringify(body);
  if (payload !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = `Bearer ${token}`;
  const started = performance.now();
  let status = 0;
  let parsed = null;
  try {
    const res = await fetch(`${base}${path}`, { method, headers: h, body: payload });
    status = res.status;
    const text = await res.text();
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  } catch {
    status = 0;
  }
  return { status, body: parsed, ms: performance.now() - started };
}

function stats(samples) {
  if (!samples.length) return { count: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return {
    count: sorted.length,
    p50: Number(at(0.5).toFixed(2)),
    p95: Number(at(0.95).toFixed(2)),
    p99: Number(at(0.99).toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}

async function setup() {
  const account = {
    mobile: mobile(),
    password: 'Passw0rd!',
    fullName: 'Load Test',
  };
  const registered = await call('/auth/register', { method: 'POST', body: account });
  if (registered.status !== 201 || !registered.body?.accessToken) {
    throw new Error(`Setup register failed: ${registered.status}`);
  }
  const token = registered.body.accessToken;

  const toppedUp = await call('/topups/card', {
    method: 'POST',
    token,
    body: { amount: '30000.00', pan: process.env.E2E_TEST_PAN || '4111111111111111' },
    headers: { 'Idempotency-Key': uid('load-topup') },
  });
  if (![200, 201].includes(toppedUp.status)) {
    throw new Error(`Setup top-up failed: ${toppedUp.status}`);
  }
  return token;
}

async function worker(token, deadline, result) {
  let iteration = 0;
  while (Date.now() < deadline) {
    iteration += 1;
    const quote = await call('/quotes', {
      method: 'POST',
      token,
      body: {
        billerCode: 'ELECTROCO',
        subscriberIdentifier: String(Date.now()).slice(-12) + String(iteration).padStart(2, '0'),
      },
    });
    const steps = [
      ['health', await call('/health')],
      ['wallet', await call('/wallets/me', { token })],
      ['quote', quote],
    ];
    if (withPayments && quote.body?.quote?.quoteId) {
      steps.push(['payment', await call('/payments', {
        method: 'POST',
        token,
        body: { quoteId: quote.body.quote.quoteId },
        headers: { 'Idempotency-Key': uid('load-pay') },
      })]);
    }
    for (const [name, response] of steps) {
      result.samples[name].push(response.ms);
      result.total += 1;
      if (response.status === 0 || response.status >= 500) result.errors += 1;
    }
  }
  return iteration;
}

async function main() {
  const token = await setup();
  const result = {
    samples: { health: [], wallet: [], quote: [], ...(withPayments ? { payment: [] } : {}) },
    total: 0,
    errors: 0,
    startedAt: new Date().toISOString(),
    config: {
      base,
      vus,
      durationSeconds: durationMs / 1000,
      rampSeconds: rampMs / 1000,
      withPayments,
      thresholds,
    },
  };

  const start = Date.now();
  const deadline = start + durationMs;
  await Promise.all(Array.from({ length: vus }, async (_, i) => {
    if (rampMs > 0) await sleep((i / vus) * rampMs);
    return worker(token, deadline, result);
  }));
  result.durationSeconds = Number(((Date.now() - start) / 1000).toFixed(2));

  const summary = {};
  for (const [name, samples] of Object.entries(result.samples)) summary[name] = stats(samples);
  const errorRatePct = result.total ? (result.errors / result.total) * 100 : 0;
  const report = {
    ...result,
    rps: Number((result.total / result.durationSeconds).toFixed(2)),
    errorRatePct: Number(errorRatePct.toFixed(2)),
    summary,
    passed: errorRatePct <= thresholds.errorRatePct &&
      Object.values(summary).every((entry) => entry.p95 <= thresholds.p95Ms),
  };
  delete report.samples;

  fs.mkdirSync('docs', { recursive: true });
  fs.writeFileSync('docs/load-test-results.json', `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exitCode = 1;
}

main().catch((err) => {
  process.stderr.write(`Load test failed: ${String(err)}\n`);
  process.exitCode = 1;
});
