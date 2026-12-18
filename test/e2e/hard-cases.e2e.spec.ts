import { execFileSync } from 'child_process';
import { createHmac } from 'crypto';

/**
 * Opt-in full-stack hard-case suite. Every case talks to the running Compose
 * stack (API + worker + PostgreSQL + Redis + mock billers/SMS). `npm test`
 * does not run it; use `npm run test:e2e` after starting the stack.
 */
const BASE = process.env.E2E_BASE_URL ?? '';
const describeE2e = BASE ? describe : describe.skip;
const hasAdmin = Boolean(process.env.E2E_ADMIN_MOBILE && process.env.E2E_ADMIN_PASSWORD);
const itAdmin = hasAdmin ? it : it.skip;
const hasDb = Boolean(process.env.DB_USER && process.env.DB_NAME);
const itDb = hasDb ? it : it.skip;

const MOCK = {
  electroco: process.env.E2E_MOCK_ELECTROCO ?? 'http://127.0.0.1:18081',
  aquaco: process.env.E2E_MOCK_AQUACO ?? 'http://127.0.0.1:18082',
  topupnet: process.env.E2E_MOCK_TOPUPNET ?? 'http://127.0.0.1:18083',
  sms: process.env.E2E_SMS_MOCK_URL ?? 'http://127.0.0.1:18085',
};

interface HttpResult {
  status: number;
  body: any;
}

interface NotificationRow {
  status: string;
  attempts: number;
  error: string;
}

const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const mobile = () => {
  const prefixDigit = ['1', '2', '5'][Math.floor(Math.random() * 3)];
  return `01${prefixDigit}${String(Date.now()).slice(-8)}`;
};
const subscriber = (billerCode: string) =>
  billerCode === 'TOPUPNET' ? mobile() : String(Date.now()).slice(-12);

async function call(url: string, init: RequestInit = {}): Promise<HttpResult> {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: any = text;
  try { body = text ? JSON.parse(text) : {}; } catch { /* keep raw text */ }
  return { status: res.status, body };
}

async function api(path: string, opts: {
  method?: string;
  token?: string;
  body?: unknown;
  raw?: string;
  headers?: Record<string, string>;
} = {}): Promise<HttpResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  const payload = opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  if (payload !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  return call(`${BASE}${path}`, { method: opts.method ?? 'GET', headers, body: payload });
}

async function control(billerUrl: string, scenario: { delayMs?: number; status?: string | null }): Promise<void> {
  await call(`${billerUrl}/__control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(scenario),
  });
}

async function smsControl(fail: boolean, reset = false): Promise<void> {
  await call(`${MOCK.sms}/__control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fail, reset }),
  });
}

async function smsMessages(): Promise<any[]> {
  const res = await call(`${MOCK.sms}/messages`);
  return Array.isArray(res.body?.messages) ? res.body.messages : [];
}

async function registerCustomer(): Promise<string> {
  const res = await api('/auth/register', {
    method: 'POST',
    body: { mobile: mobile(), password: 'Passw0rd!', fullName: 'E2E Hard Case' },
  });
  expect(res.status).toBe(201);
  expect(typeof res.body.accessToken).toBe('string');
  return res.body.accessToken as string;
}

async function topUp(token: string, amount: string): Promise<void> {
  const res = await api('/topups/card', {
    method: 'POST',
    token,
    body: { amount, pan: process.env.E2E_TEST_PAN ?? '4111111111111111' },
    headers: { 'Idempotency-Key': uid('e2e-topup') },
  });
  expect([200, 201]).toContain(res.status);
}

/** A brand-new customer with its own wallet, isolated from other cases. */
async function fundedCustomer(amount = '5000.00'): Promise<string> {
  const token = await registerCustomer();
  await topUp(token, amount);
  return token;
}

async function quote(token: string, billerCode: string, requestedAmount?: string): Promise<any> {
  const res = await api('/quotes', {
    method: 'POST',
    token,
    body: {
      billerCode,
      subscriberIdentifier: subscriber(billerCode),
      ...(requestedAmount ? { requestedAmount } : {}),
    },
  });
  if (![200, 201].includes(res.status)) {
    throw new Error(`Quote failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  expect(res.body?.quote?.quoteId).toBeTruthy();
  return res.body;
}

async function pay(token: string, quoteId: string, key = uid('e2e-pay')): Promise<HttpResult> {
  return api('/payments', {
    method: 'POST',
    token,
    body: { quoteId },
    headers: { 'Idempotency-Key': key },
  });
}

async function wallet(token: string): Promise<{ available: string; held: string }> {
  const res = await api('/wallets/me', { token });
  expect(res.status).toBe(200);
  return { available: res.body.available, held: res.body.held };
}

async function adminToken(): Promise<string> {
  const res = await api('/auth/login', {
    method: 'POST',
    body: { mobile: process.env.E2E_ADMIN_MOBILE, password: process.env.E2E_ADMIN_PASSWORD },
  });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

async function signedCallback(paymentRef: string, status: string, billerReference: string): Promise<HttpResult> {
  const raw = JSON.stringify({ paylinkReference: paymentRef, status, billerReference });
  const secret = process.env.E2E_CALLBACK_SECRET ?? '';
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  return api('/callbacks/topupnet', { method: 'POST', raw, headers: { 'x-signature': signature } });
}

function readNotification(paymentRef: string): NotificationRow | null {
  const escaped = paymentRef.replace(/'/g, "''");
  const sql = `SELECT status || '|' || attempt_count || '|' || COALESCE(last_error, '') FROM notifications WHERE payment_ref = '${escaped}' ORDER BY id DESC LIMIT 1`;
  const output = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', process.env.DB_USER ?? 'paylink', '-d', process.env.DB_NAME ?? 'paylink', '-Atc', sql],
    { encoding: 'utf8' },
  ).trim();
  if (!output) return null;
  const [status, attempts, error] = output.split('|');
  return { status, attempts: Number(attempts), error: error ?? '' };
}

async function waitForNotification(
  paymentRef: string,
  done: (row: NotificationRow) => boolean,
  label: string,
  timeoutMs = 90_000,
): Promise<NotificationRow> {
  const deadline = Date.now() + timeoutMs;
  let last: NotificationRow | null = null;
  while (Date.now() < deadline) {
    last = readNotification(paymentRef);
    if (last && done(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for ${label}; last row=${JSON.stringify(last)}`);
}

describeE2e('PayLink full-stack hard cases (HTTP + running stack)', () => {
  let customerToken: string;

  beforeAll(async () => {
    customerToken = await registerCustomer();
    await topUp(customerToken, '5000.00');
  });

  beforeEach(async () => {
    await Promise.all([
      control(MOCK.electroco, { delayMs: 0, status: null }),
      control(MOCK.aquaco, { delayMs: 0, status: null }),
      control(MOCK.topupnet, { delayMs: 0, status: null }),
      smsControl(false, true),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      control(MOCK.electroco, { delayMs: 0, status: null }),
      control(MOCK.aquaco, { delayMs: 0, status: null }),
      control(MOCK.topupnet, { delayMs: 0, status: null }),
      smsControl(false, true),
    ]);
  });

  it('HC-1: a 12 s biller timeout resolves to UNKNOWN and keeps funds held', async () => {
    const q = await quote(customerToken, 'ELECTROCO');
    const before = await wallet(customerToken);
    await control(MOCK.electroco, { delayMs: 12_000 });

    try {
      const result = await pay(customerToken, q.quote.quoteId);
      expect([200, 202]).toContain(result.status);
      expect(['UNKNOWN', 'FUNDS_HELD']).toContain(result.body.status);
      const after = await wallet(customerToken);
      expect(Number(after.held)).toBeGreaterThan(Number(before.held));
    } finally {
      await control(MOCK.electroco, { delayMs: 0, status: null });
    }
  });

  it('HC-2: an AquaCo refusal ends REFUNDED with no held funds', async () => {
    const q = await quote(customerToken, 'AQUACO');
    const before = await wallet(customerToken);
    await control(MOCK.aquaco, { status: 'REFUSED' });

    try {
      const result = await pay(customerToken, q.quote.quoteId);
      expect(result.status).toBe(200);
      expect(result.body.status).toBe('REFUNDED');
      const after = await wallet(customerToken);
      // The hold taken for this payment is released again.
      expect(after.held).toBe(before.held);
      expect(after.available).toBe(before.available);
    } finally {
      await control(MOCK.aquaco, { delayMs: 0, status: null });
    }
  });

  it('HC-3: an identical duplicate payment replays one result without a second biller call', async () => {
    const q = await quote(customerToken, 'ELECTROCO');
    const key = uid('hc3');
    const first = await pay(customerToken, q.quote.quoteId, key);
    const replay = await pay(customerToken, q.quote.quoteId, key);
    expect(first.body.paymentRef).toBeTruthy();
    expect(replay.body.paymentRef).toBe(first.body.paymentRef);
    expect(replay.body.cached).toBe(true);
  });

  itAdmin('HC-4: adding a biller is a catalog/config change visible through the API', async () => {
    const token = await adminToken();
    const code = `E2EB${String(Date.now()).slice(-5)}`;
    const created = await api('/admin/billers', {
      method: 'POST',
      token,
      body: {
        code,
        name: `E2E Biller ${code}`,
        billerType: 'LIVE',
        feeStrategyType: 'FIXED',
        feeConfig: { amount: '1.00' },
        isActive: true,
      },
    });
    expect([200, 201]).toContain(created.status);
    const catalog = await api('/catalog/billers', { token: customerToken });
    expect(catalog.status).toBe(200);
    expect(JSON.stringify(catalog.body)).toContain(code);
  });

  it('HC-5: concurrent holds cannot make the ledger-derived balance negative', async () => {
    const contender = await registerCustomer();
    // Exactly one wallet balance can cover one 128.00 EGP payment, so a
    // second concurrent hold must be rejected instead of going negative.
    await topUp(contender, '128.00');
    const q = await quote(contender, 'ELECTROCO');
    const results = await Promise.all(
      Array.from({ length: 4 }, () => pay(contender, q.quote.quoteId)),
    );
    const accepted = results.filter((r) => r.status === 200 || r.status === 202);
    expect(accepted).toHaveLength(1);
    expect(accepted[0].body.status).toBe('COMPLETED');
    const after = await wallet(contender);
    expect(Number(after.available)).toBeGreaterThanOrEqual(0);
    expect(Number(after.held)).toBeGreaterThanOrEqual(0);
  });

  itDb('HC-6: an SMS outage retries then marks the notification UNDELIVERED without throwing', async () => {
    const payer = await fundedCustomer();
    await smsControl(true, true);
    const asyncPayment = await pay(
      payer,
      (await quote(payer, 'TOPUPNET', '50.00')).quote.quoteId,
    );
    expect(['UNKNOWN', 'FUNDS_HELD']).toContain(asyncPayment.body.status);
    const callback = await signedCallback(asyncPayment.body.paymentRef, 'CONFIRMED', `SMS-${Date.now()}`);
    expect(callback.status).toBe(200);

    const undelivered = await waitForNotification(
      asyncPayment.body.paymentRef,
      (row) => row.status === 'UNDELIVERED' && row.attempts === 4,
      'undelivered notification',
    );
    expect(undelivered.error).toContain('SMS gateway returned 503');
    expect((await smsMessages()).length).toBeGreaterThanOrEqual(4);

    await smsControl(false, true);
    const recoveredPayment = await pay(
      payer,
      (await quote(payer, 'TOPUPNET', '50.00')).quote.quoteId,
    );
    expect(['UNKNOWN', 'FUNDS_HELD']).toContain(recoveredPayment.body.status);
    const recoveredCallback = await signedCallback(recoveredPayment.body.paymentRef, 'CONFIRMED', `SMS-${Date.now()}`);
    expect(recoveredCallback.status).toBe(200);
    const recovered = await waitForNotification(
      recoveredPayment.body.paymentRef,
      (row) => row.status === 'SENT',
      'sent notification after recovery',
    );
    expect(recovered.error).toBe('');
  });

  it('HC-7: a conflicting callback is deduped and an async callback is applied once', async () => {
    const payer = await fundedCustomer();
    const completed = await pay(payer, (await quote(payer, 'ELECTROCO')).quote.quoteId);
    expect(completed.body.status).toBe('COMPLETED');
    const before = await wallet(payer);

    const conflict = await signedCallback(completed.body.paymentRef, 'FAILED', `CONFLICT-${Date.now()}`);
    expect(conflict.status).toBe(200);
    expect(conflict.body.deduped).toBe(true);
    const afterConflict = await wallet(payer);
    expect(afterConflict.available).toBe(before.available);
    expect(afterConflict.held).toBe(before.held);

    const asyncPayment = await pay(
      payer,
      (await quote(payer, 'TOPUPNET', '50.00')).quote.quoteId,
    );
    expect([200, 202]).toContain(asyncPayment.status);
    expect(['UNKNOWN', 'FUNDS_HELD']).toContain(asyncPayment.body.status);

    const first = await signedCallback(asyncPayment.body.paymentRef, 'CONFIRMED', `TOP-E2E-${Date.now()}`);
    const duplicate = await signedCallback(asyncPayment.body.paymentRef, 'CONFIRMED', `TOP-E2E-${Date.now()}`);
    expect(first.status).toBe(200);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.deduped).toBe(true);
  });

  itAdmin('HC-8: a settlement amount mismatch is flagged and never rewrites a completed payment', async () => {
    const token = await adminToken();
    const payer = await fundedCustomer();
    const paid = await pay(payer, (await quote(payer, 'ELECTROCO')).quote.quoteId);
    expect(paid.body.status).toBe('COMPLETED');
    const before = await wallet(payer);

    const raw = `payment_ref,status,amount,biller_reference\n${paid.body.paymentRef},PAID,999.99,E2E-MISMATCH\n`;
    const res = await api('/reconciliation/settlements/ELECTROCO', {
      method: 'POST',
      token,
      body: { raw },
    });
    expect([200, 201]).toContain(res.status);
    expect(res.body.summary.discrepancies).toBeGreaterThanOrEqual(1);

    const after = await wallet(payer);
    expect(after.available).toBe(before.available);
    expect(after.held).toBe(before.held);
  });

  itAdmin('HC-9: re-uploading the same settlement file is a safe no-op', async () => {
    const token = await adminToken();
    const payer = await fundedCustomer();
    const paid = await pay(payer, (await quote(payer, 'ELECTROCO')).quote.quoteId);
    expect(paid.body.status).toBe('COMPLETED');
    const raw = `payment_ref,status,amount,biller_reference\n${paid.body.paymentRef},PAID,125.50,E2E-DUP\n`;
    const importFile = () => api('/reconciliation/settlements/ELECTROCO', {
      method: 'POST',
      token,
      body: { raw },
    });

    const first = await importFile();
    const duplicate = await importFile();
    expect([200, 201]).toContain(first.status);
    expect(first.body.duplicate).toBe(false);
    expect([200, 201]).toContain(duplicate.status);
    expect(duplicate.body.duplicate).toBe(true);
  });
});
