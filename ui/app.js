/*
 * PayLink demo UI — dependency-free single-page app.
 * Every network call maps 1:1 to a real PayLink backend endpoint (see docs/openapi.json).
 * No mock or fake data is generated here: all amounts, states, references and errors
 * shown in the UI come from the API response.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  var STORAGE_KEYS = {
    apiBase: 'paylink.ui.apiBase',
    session: 'paylink.ui.session',
    recentPayments: 'paylink.ui.recentPayments',
    lastPayment: 'paylink.ui.lastPayment',
  };

  var PAYMENT_STATES = ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED'];
  var STATE_LABELS = {
    INITIATED: 'Initiated', FUNDS_HELD: 'Funds Held', SENT_TO_BILLER: 'Sent to Biller',
    COMPLETED: 'Completed', FAILED: 'Failed', UNKNOWN: 'Unknown', REJECTED: 'Rejected', REFUNDED: 'Refunded',
  };
  var STATE_CLASSES = {
    INITIATED: 'state-initiated', FUNDS_HELD: 'state-funds_held', SENT_TO_BILLER: 'state-sent_to_biller',
    COMPLETED: 'state-completed', FAILED: 'state-failed', UNKNOWN: 'state-unknown', REJECTED: 'state-rejected', REFUNDED: 'state-refunded',
  };
  var LIFECYCLE_PATHS = [
    ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED'],
    ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'FAILED', 'REFUNDED'],
    ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'REJECTED', 'REFUNDED'],
    ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'UNKNOWN', 'COMPLETED', 'REFUNDED'],
  ];
  var ROLES = ['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'FINANCE_ANALYST', 'AUDITOR'];
  var ROLE_DESC = {
    CUSTOMER: 'Pay bills from your own wallet',
    AGENT: 'Pay bills and top up customers with cash',
    ADMIN: 'Reconciliation, reports, catalog & config',
    SUPPORT: 'Payment lookup and account block / unblock',
    FINANCE_ANALYST: 'Settlement file reconciliation',
    AUDITOR: 'Read-only audit logs',
  };

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function attr(v) { return esc(v); }
  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = []; for (var j = 0; j < 16; j++) h.push((b[j] + 256).toString(16).slice(1));
    return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
  }
  function loadJSON(key, fallback) {
    try { var raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function saveJSON(key, value) {
    try { if (value === null || value === undefined) window.localStorage.removeItem(key); else window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDateTime(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (isNaN(d.getTime())) return esc(v);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function fmtTime(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (isNaN(d.getTime())) return esc(v);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function short(v, n) { var s = String(v === null || v === undefined ? '' : v); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function pretty(v) { try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); } }
  function todayCairo() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch (e) { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  }

  // ---------------------------------------------------------------------------
  // Inline SVG icons
  // ---------------------------------------------------------------------------
  var ICONS = {
    shield: '<path d="M12 3l7 3v5c0 4.4-2.9 8.3-7 9.5C7.9 19.3 5 15.4 5 11V6l7-3z"/>',
    wallet: '<path d="M3 7a2 2 0 012-2h12a2 2 0 012 2v1h-3a2 2 0 000 4h3v3a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/><circle cx="16" cy="10" r="1" fill="currentColor" stroke="none"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.5a3.5 3.5 0 010 7M18 20a6.5 6.5 0 00-2-4.7"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 6.3"/><path d="M20 5v6h-6"/>',
    logout: '<path d="M10 4H5v16h5"/><path d="M15 8l4 4-4 4M19 12H9"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
    copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V6a2 2 0 012-2h9"/>',
    lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4 18-7z"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
    file: '<path d="M6 3h8l4 4v14H6V3z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    bolt: '<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    building: '<path d="M4 21V5l8-3 8 3v16"/><path d="M9 21v-5h6v5"/><path d="M8 9h2M14 9h2M8 13h2M14 13h2"/>',
  };
  function icon(name, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  // ---------------------------------------------------------------------------
  // Session & settings
  // ---------------------------------------------------------------------------
  function defaultBase() {
    var cfg = window.PAYLINK_CONFIG || {};
    return String(cfg.API_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  }
  function apiBase() {
    var saved = '';
    try { saved = window.localStorage.getItem(STORAGE_KEYS.apiBase) || ''; } catch (e) { saved = ''; }
    return String(saved || defaultBase()).replace(/\/+$/, '');
  }
  function setApiBase(base) {
    var clean = String(base || '').trim().replace(/\/+$/, '');
    try { if (!clean || clean === defaultBase()) window.localStorage.removeItem(STORAGE_KEYS.apiBase); else window.localStorage.setItem(STORAGE_KEYS.apiBase, clean); } catch (e) { /* ignore */ }
  }
  var session = loadJSON(STORAGE_KEYS.session, null);
  function setSession(s) { session = s; saveJSON(STORAGE_KEYS.session, s); }
  function isLoggedIn() { return !!(session && session.accessToken && session.account); }
  function secondsLeft() {
    if (!session || !session.expiresAt) return 0;
    return Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000));
  }
  function role() { return session && session.account ? session.account.role : ''; }
  function hasRole() {
    var allowed = Array.prototype.slice.call(arguments);
    return allowed.indexOf(role()) !== -1;
  }

  var recentPayments = loadJSON(STORAGE_KEYS.recentPayments, []);
  var lastPayment = loadJSON(STORAGE_KEYS.lastPayment, null);
  function rememberPayment(entry) {
    recentPayments = [entry].concat(recentPayments.filter(function (p) { return p.paymentRef !== entry.paymentRef; })).slice(0, 12);
    saveJSON(STORAGE_KEYS.recentPayments, recentPayments);
  }
  function setLastPayment(p) { lastPayment = p; saveJSON(STORAGE_KEYS.lastPayment, p); }

  // ---------------------------------------------------------------------------
  // API client
  // ---------------------------------------------------------------------------
  function authHeaders(token, extra) {
    var h = { Accept: 'application/json' };
    if (extra) Object.keys(extra).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== null) h[k] = extra[k]; });
    if (token && session) h.Authorization = 'Bearer ' + session.accessToken;
    return h;
  }

  function api(path, opts) {
    opts = opts || {};
    var token = opts.token !== false;
    var headers = authHeaders(token, opts.headers);
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    var init = { method: opts.method || 'GET', headers: headers };
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    return fetch(apiBase() + path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (res.status === 401 && token && opts.retry !== false && session && session.refreshToken) {
          return refreshSession().then(function (ok) {
            if (!ok) { sessionExpired(); return { ok: res.ok, status: res.status, data: data, text: text }; }
            return api(path, Object.assign({}, opts, { retry: false }));
          });
        }
        if (res.status === 401 && token && opts.retry !== false && session && !opts.keepSession) {
          sessionExpired();
        }
        return { ok: res.ok, status: res.status, data: data, text: text };
      });
    }).catch(function (err) {
      return { ok: false, status: 0, data: null, text: '', networkError: (err && err.message) ? err.message : 'Network request failed' };
    });
  }

  function refreshSession() {
    if (!session || !session.refreshToken) return Promise.resolve(false);
    var oldRefresh = session.refreshToken;
    return fetch(apiBase() + '/auth/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refreshToken: oldRefresh }),
    }).then(function (res) {
      return res.text().then(function (t) {
        if (!res.ok) return false;
        var d = null; try { d = JSON.parse(t); } catch (e) { return false; }
        if (!d || !d.accessToken) return false;
        setSession({
          accessToken: d.accessToken, refreshToken: d.refreshToken || oldRefresh,
          expiresIn: d.expiresIn || 900, expiresAt: Date.now() + (Number(d.expiresIn) || 900) * 1000,
          account: d.account || session.account,
        });
        var dot = document.getElementById('health-dot');
        return true;
      });
    }).catch(function () { return false; });
  }

  function errorInfo(res) {
    if (res.networkError) {
      return {
        status: 0, code: 'NETWORK_ERROR', title: 'Cannot reach the API',
        message: res.networkError + ' — is the backend running at ' + apiBase() + '?',
        details: [],
      };
    }
    var d = res.data, message = '', code = '', details = [];
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      message = d.message !== undefined ? d.message : (d.error || '');
      if (Array.isArray(message)) { details = message.slice(); message = message.join('; '); }
      code = d.code || '';
      if (d.details !== undefined && d.details !== null) {
        var raw = d.details;
        if (Array.isArray(raw)) details = details.concat(raw);
        else if (raw && Array.isArray(raw.errors)) details = details.concat(raw.errors);
        else details = details.concat([raw]);
      }
    } else if (res.text) {
      message = res.text;
    }
    if (!message) message = res.status ? 'Request failed with HTTP ' + res.status : 'Request failed';
    return {
      status: res.status, code: code,
      title: 'HTTP ' + res.status + (code ? ' · ' + code : ''),
      message: String(message), details: details,
    };
  }

  function detailLines(details) {
    var out = [];
    (details || []).forEach(function (d) {
      if (d === null || d === undefined) return;
      if (typeof d === 'string') { out.push(d); return; }
      if (typeof d === 'object') {
        if (d.field || d.message) { out.push((d.field ? d.field + ': ' : '') + (d.message || '')); return; }
        out.push(pretty(d));
      } else out.push(String(d));
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Reusable HTML fragments
  // ---------------------------------------------------------------------------
  function statusBadge(state, small) {
    var s = String(state || '').toUpperCase();
    var cls = STATE_CLASSES[s] || 'state-initiated';
    return '<span class="badge ' + cls + (small ? ' badge-sm' : '') + '"><span class="dot"></span>' + esc(STATE_LABELS[s] || s || '—') + '</span>';
  }
  function roleBadge(r, small) {
    var map = { CUSTOMER: 'badge-info', AGENT: 'badge-violet', ADMIN: 'badge-danger', SUPPORT: 'badge-teal', FINANCE_ANALYST: 'badge-warning', AUDITOR: 'badge-neutral' };
    return '<span class="badge ' + (map[r] || 'badge-neutral') + (small ? ' badge-sm' : '') + '">' + esc(r || '—') + '</span>';
  }
  function bannerHtml(kind, title, message, opts) {
    opts = opts || {};
    var ico = kind === 'error' ? 'alert' : kind === 'success' ? 'check' : kind === 'warning' ? 'alert' : 'info';
    var lines = detailLines(opts.details);
    var meta = opts.meta || '';
    return '<div class="banner banner-' + kind + '" role="' + (kind === 'error' ? 'alert' : 'status') + '">' +
      '<span class="banner-icon">' + icon(ico) + '</span>' +
      '<div class="banner-body">' +
      (title ? '<div class="banner-title">' + esc(title) + '</div>' : '') +
      (message ? '<div class="banner-message break">' + esc(message) + '</div>' : '') +
      (meta ? '<div class="banner-meta">' + meta + '</div>' : '') +
      (lines.length ? '<ul class="banner-details">' + lines.map(function (l) { return '<li class="break">' + esc(l) + '</li>'; }).join('') + '</ul>' : '') +
      (opts.raw ? '<pre class="code-block">' + esc(opts.raw) + '</pre>' : '') +
      '</div>' +
      (opts.dismissable ? '<button type="button" class="banner-close" data-dismiss="' + attr(opts.dismissKey || '') + '" aria-label="Dismiss">×</button>' : '') +
      '</div>';
  }
  function errorBanner(res, titlePrefix) {
    var info = errorInfo(res);
    if (titlePrefix) info.title = titlePrefix + ' — ' + info.title;
    return bannerHtml('error', info.title, info.message, { details: info.details });
  }
  function loadingBlock(text) {
    return '<div class="loading-block"><span class="spinner"></span>' + esc(text || 'Loading…') + '</div>';
  }
  function emptyBlock(title, text, ico) {
    return '<div class="empty"><span class="empty-ico">' + icon(ico || 'receipt') + '</span><strong>' + esc(title) + '</strong>' + (text ? '<span>' + esc(text) + '</span>' : '') + '</div>';
  }
  function fieldHtml(id, label, opts) {
    opts = opts || {};
    var req = opts.required ? '<span class="required">*</span>' : (opts.optional ? '<span class="optional">optional</span>' : '');
    var control;
    if (opts.type === 'select') {
      control = '<select id="' + attr(id) + '"' + (opts.disabled ? ' disabled' : '') + '>' + (opts.options || []).map(function (o) {
        return '<option value="' + attr(o.value) + '"' + (String(o.value) === String(opts.value === undefined ? '' : opts.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
      }).join('') + '</select>';
    } else if (opts.type === 'textarea') {
      control = '<textarea id="' + attr(id) + '" class="' + (opts.mono ? 'mono' : '') + '" placeholder="' + attr(opts.placeholder || '') + '"' + (opts.rows ? ' rows="' + opts.rows + '"' : '') + '>' + esc(opts.value === undefined ? '' : opts.value) + '</textarea>';
    } else {
      control = '<input id="' + attr(id) + '" type="' + attr(opts.type || 'text') + '" class="' + (opts.mono ? 'mono' : '') + '" value="' + attr(opts.value === undefined ? '' : opts.value) + '" placeholder="' + attr(opts.placeholder || '') + '"' +
        (opts.inputmode ? ' inputmode="' + attr(opts.inputmode) + '"' : '') + (opts.autocomplete ? ' autocomplete="' + attr(opts.autocomplete) + '"' : '') + (opts.min !== undefined ? ' min="' + attr(opts.min) + '"' : '') + (opts.max !== undefined ? ' max="' + attr(opts.max) + '"' : '') +
        (opts.step ? ' step="' + attr(opts.step) + '"' : '') + (opts.disabled ? ' disabled' : '') + (opts.list ? ' list="' + attr(opts.list) + '"' : '') + ' />';
    }
    return '<div class="field"><label for="' + attr(id) + '">' + esc(label) + ' ' + req + '</label>' + control + (opts.hint ? '<div class="hint">' + opts.hint + '</div>' : '') + '</div>';
  }
  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function trimmed(id) { return String(val(id) || '').trim(); }
  function setLoading(btn, on) {
    if (!btn) return;
    btn.classList.toggle('loading', !!on);
    btn.disabled = !!on;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(function () { return false; });
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);
      ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { /* ignore */ }
    return Promise.resolve(true);
  }

  var copyToastTimer = null;
  function toast(msg) {
    var el = document.getElementById('pl-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pl-toast';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:9px 16px;border-radius:10px;font-size:13px;z-index:9999;box-shadow:0 12px 30px -10px rgba(0,0,0,.5);opacity:0;transition:opacity .2s ease;pointer-events:none;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    if (copyToastTimer) clearTimeout(copyToastTimer);
    copyToastTimer = setTimeout(function () { el.style.opacity = '0'; }, 1800);
  }

  function kv(label, value, mono) {
    return '<div class="meta-item"><div class="meta-label">' + esc(label) + '</div><div class="meta-value' + (mono ? ' mono' : '') + '">' + (value === null || value === undefined || value === '' ? '—' : esc(value)) + '</div></div>';
  }
  function lifecycleHtml(reached, current) {
    var set = {}; (reached || []).forEach(function (s) { set[String(s).toUpperCase()] = true; });
    var cur = String(current || '').toUpperCase();
    var path = LIFECYCLE_PATHS[0];
    for (var i = 0; i < LIFECYCLE_PATHS.length; i++) {
      if (LIFECYCLE_PATHS[i].indexOf(cur) !== -1) { path = LIFECYCLE_PATHS[i]; break; }
    }
    return '<div class="lifecycle">' + path.map(function (s, idx) {
      var cls = 'lifecycle-step' + (set[s] || s === cur ? ' reached' : '') + (s === cur ? ' current' : '');
      return (idx ? '<span class="lifecycle-arrow">→</span>' : '') + '<span class="badge ' + (STATE_CLASSES[s] || 'state-initiated') + ' ' + cls + '">' + esc(STATE_LABELS[s] || s) + '</span>';
    }).join('') + '</div>';
  }
  function allStatesLegend() {
    return '<div class="legend">' + PAYMENT_STATES.map(function (s) { return statusBadge(s, true); }).join('') + '</div>';
  }

  // ---------------------------------------------------------------------------
  // App state (per view, survives re-renders)
  // ---------------------------------------------------------------------------
  var VS = {
    auth: { tab: 'login', role: 'CUSTOMER', error: null, notice: null, health: null, baseDraft: apiBase(), form: {} },
    wallet: { error: null, result: null, resultType: 'card', page: 1, loading: false },
    inquiry: { error: null, selected: null, serviceCode: '', values: {}, quote: null, loading: false, billers: null, billersError: null },
    pay: { error: null, quote: null, key: uuid(), result: null, httpStatus: null, loading: false, keyNote: '' },
    timeline: { ref: '', error: null, loading: false, result: null, fromLocal: false, auto: false },
    support: { error: null, notice: null, lookupRef: '', lookup: null, lookupError: null, lookupBusy: false, blockResult: null, blockError: null, blockBusy: false, settleResult: null, settleError: null, settleBusy: false, billers: null, tab: 'lookup', audit: null, auditError: null, auditBusy: false, auditFilters: {}, daily: null, dailyError: null, dailyBusy: false, dailyDate: todayCairo(), catalog: null, catalogError: null, catalogBusy: false, catalogNotice: null, config: null, configError: null, configBusy: false, configNotice: null, batchBiller: '', batchDate: todayCairo(), batchUpload: null, batchUploadError: null, batchUploadBusy: false, batchRaw: '', batchSummary: null, batchResultError: null, batchResultBusy: false, verifRequests: null, verifError: null, verifBusy: false, verifReason: '', verifResult: null, directResult: null, directError: null, directBusy: false, staffResult: null, staffError: null, staffBusy: false },
    verification: { request: null, loaded: false, error: null, busy: false, note: '', notice: null },
  };
  var activeView = 'account';
  var timers = [];
  var viewTimers = [];
  function clearTimers() { timers.forEach(function (t) { clearInterval(t); clearTimeout(t); }); timers = []; }

  // ---------------------------------------------------------------------------
  // Health check
  // ---------------------------------------------------------------------------
  function checkHealth(base, cb) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 4000) : null;
    fetch((base || apiBase()).replace(/\/+$/, '') + '/health', { method: 'GET', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { if (timer) clearTimeout(timer); cb(res.ok ? 'ok' : 'bad', res.status); })
      .catch(function () { if (timer) clearTimeout(timer); cb('bad', 0); });
  }

  // ---------------------------------------------------------------------------
  // Auth view
  // ---------------------------------------------------------------------------
  function applyAuthResult(d) {
    resetWalletState(); // never show a previous account's cached balances
    resetVerificationState();
    setSession({
      accessToken: d.accessToken,
      refreshToken: d.refreshToken,
      expiresIn: Number(d.expiresIn) || 900,
      expiresAt: Date.now() + (Number(d.expiresIn) || 900) * 1000,
      account: d.account,
    });
  }

  function renderAuth() {
    clearTimers();
    var a = VS.auth;
    var app = document.getElementById('app');
    var tab = a.tab;
    var f = a.form || {};
    var health = a.health;
    var healthHtml = '<span class="health-dot' + (health === 'ok' ? ' ok' : health === 'bad' ? ' bad' : '') + '" id="auth-health-dot"></span>' +
      '<span id="auth-health-text">' + (health === 'ok' ? 'API reachable — healthy' : health === 'bad' ? 'API not reachable at this address' : 'API health not checked yet') + '</span>' +
      '<button type="button" class="btn btn-ghost btn-sm right" id="auth-health-btn">Check</button>';
    a.healthHtml = healthHtml;

    app.innerHTML =
      '<div class="auth-page"><div class="auth-shell">' +
      '  <section class="auth-hero">' +
      '    <div class="brand"><span class="brand-mark">' + icon('bolt') + '</span><span class="brand-text"><strong>PayLink</strong><span>Bill payments</span></span></div>' +
      '    <div class="stack-sm"><h1>Pay bills, track every piastre, resolve every exception.</h1>' +
      '      <p class="lead">A demo console wired directly to the PayLink backend API. No mock data — balances, quotes, payment states and errors all come straight from the running service.</p></div>' +
      '    <ul class="auth-points">' +
      '      <li><span class="pt-ico">' + icon('wallet') + '</span><span><strong>Wallet &amp; ledger</strong> — EGP balances, card top-ups and an append-only ledger history.</span></li>' +
      '      <li><span class="pt-ico">' + icon('search') + '</span><span><strong>Bill inquiry</strong> — live biller catalog, validated input fields and exact quote breakdowns.</span></li>' +
      '      <li><span class="pt-ico">' + icon('shield') + '</span><span><strong>Safe payments</strong> — Idempotency-Key on every pay call, with replay to verify cached results.</span></li>' +
      '      <li><span class="pt-ico">' + icon('users') + '</span><span><strong>Support &amp; reconciliation</strong> — role-gated payment lookup, account block and settlement import.</span></li>' +
      '    </ul>' +
      '    <div class="auth-hero-foot"><span>Backend default: <code>http://localhost:3000</code> · docs at <code>/docs</code></span><span>This UI is served statically from <code>ui/</code>. Start it with <code>npm run ui</code>.</span></div>' +
      '  </section>' +
      '  <section class="auth-panel">' +
      '    <div class="auth-panel-head"><h2>Welcome to PayLink</h2><p>Sign in with your mobile number or create a customer account.</p></div>' +
      '    <div class="auth-tabs" role="tablist">' +
      '      <button type="button" role="tab" data-auth-tab="login" class="' + (tab === 'login' ? 'active' : '') + '" aria-selected="' + (tab === 'login') + '">Login</button>' +
      '      <button type="button" role="tab" data-auth-tab="register" class="' + (tab === 'register' ? 'active' : '') + '" aria-selected="' + (tab === 'register') + '">Register</button>' +
      '    </div>' +
      (a.error ? errorBanner(a.error) : '') +
      (a.notice ? bannerHtml(a.notice.kind || 'success', a.notice.title, a.notice.message, { details: a.notice.details }) : '') +
      '    <form class="form" id="auth-form" novalidate>' +
      (tab === 'register' ? fieldHtml('auth-fullName', 'Full name', { value: f.fullName || '', placeholder: 'e.g. Nour Hassan', autocomplete: 'name', required: true }) : '') +
      fieldHtml('auth-mobile', 'Mobile number', { value: f.mobile || '', placeholder: '01xxxxxxxxx or +201xxxxxxxxx', type: 'tel', inputmode: 'tel', autocomplete: 'tel', required: true, hint: 'Egyptian mobile number. The API normalises <strong>+20…</strong> numbers to <strong>01…</strong>.' }) +
      fieldHtml('auth-password', 'Password', { value: f.password || '', type: 'password', placeholder: tab === 'register' ? 'At least 8 characters, 1 letter + 1 digit' : 'Your password', autocomplete: tab === 'register' ? 'new-password' : 'current-password', required: true }) +
      (tab === 'register' ?
        '      <div class="field"><span class="field-label">Account role on self-registration</span>' +
        '        <div class="role-choice">' +
        '          <label class="role-option active"><input type="radio" name="auth-role" value="CUSTOMER" checked /><span>CUSTOMER<small>Pay bills from own wallet</small></span></label>' +
        '          <label class="role-option disabled" title="Self-registration always creates CUSTOMER accounts"><input type="radio" name="auth-role" value="AGENT" disabled /><span>AGENT<small>Not self-registerable</small></span></label>' +
        '        </div>' +
        '        <div class="hint"><strong>Note:</strong> <code>POST /auth/register</code> always creates a <strong>CUSTOMER</strong> account; AGENT and staff roles are provisioned server-side and can then log in from the Login tab.</div>' +
        '      </div>' : '') +
      '      <div class="checkline"><input type="checkbox" id="auth-keep" ' + (f.keep ? 'checked' : '') + ' /><label for="auth-keep">Keep my session across page reloads (tokens are stored in this browser\'s localStorage).</label></div>' +
      '      <div class="form-actions"><button type="submit" class="btn btn-primary btn-lg btn-block" id="auth-submit">' + (tab === 'login' ? 'Login' : 'Create customer account') + '</button></div>' +
      '    </form>' +
      '    <div class="conn-box">' +
      '      <label class="field-label" for="auth-base">API base URL</label>' +
      '      <div class="input-row"><input id="auth-base" class="mono" type="url" value="' + attr(a.baseDraft || apiBase()) + '" placeholder="http://localhost:3000" spellcheck="false" /><button type="button" class="btn btn-secondary btn-sm" id="auth-apply-base">Apply</button></div>' +
      '      <div class="health-line" id="auth-health-line">' + healthHtml + '</div>' +
      '      <div class="hint">Stored per browser in <code>localStorage</code>. Default comes from <code>ui/config.js</code>.</div>' +
      '    </div>' +
      '  </section>' +
      '</div></div>';

    // Tabs
    Array.prototype.forEach.call(app.querySelectorAll('[data-auth-tab]'), function (btn) {
      btn.addEventListener('click', function () {
        VS.auth.tab = btn.getAttribute('data-auth-tab');
        VS.auth.error = null; VS.auth.notice = null;
        renderAuth();
      });
    });

    // Submit
    var form = document.getElementById('auth-form');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var mobile = trimmed('auth-mobile');
      var password = val('auth-password');
      var fullName = trimmed('auth-fullName');
      VS.auth.form = { mobile: mobile, password: password, fullName: fullName, keep: document.getElementById('auth-keep').checked };
      VS.auth.error = null; VS.auth.notice = null;
      var btn = document.getElementById('auth-submit');
      var payload = VS.auth.tab === 'register' ? { mobile: mobile, password: password, fullName: fullName } : { mobile: mobile, password: password };
      setLoading(btn, true);
      api('/auth/' + (VS.auth.tab === 'register' ? 'register' : 'login'), { method: 'POST', body: payload, token: false }).then(function (res) {
        setLoading(btn, false);
        if (!res.ok) { VS.auth.error = res; renderAuth(); return; }
        if (!res.data || !res.data.accessToken || !res.data.account) {
          VS.auth.error = { status: res.status, data: { code: 'UNEXPECTED_RESPONSE', message: 'The auth endpoint returned an unexpected payload.' }, text: res.text };
          renderAuth(); return;
        }
        applyAuthResult(res.data);
        VS.auth.form = {};
        VS.auth.error = null; VS.auth.notice = null;
        if (!VS.auth.tab || VS.auth.tab === 'register') {
          // just registered — land on wallet with a small note
          VS.auth.notice = null;
        }
        var fallback = canPayBills() ? '#/wallet' : (availableTools() ? '#/support' : '#/account');
        var hash = window.location.hash && window.location.hash.indexOf('#/') === 0 ? window.location.hash : fallback;
        if (hash === '#/account' || hash === '#/login' || hash === '#/') hash = fallback;
        if (!canPayBills() && (hash === '#/wallet' || hash === '#/pay')) hash = fallback;
        if (!availableTools() && hash === '#/support') hash = fallback;
        window.location.hash = hash;
        route();
      });
    });

    // API base override
    function applyBase() {
      var draft = trimmed('auth-base');
      if (draft && !/^https?:\/\/[^\s/]+/i.test(draft)) {
        VS.auth.error = { status: 0, data: { code: 'INVALID_URL', message: 'API base URL must start with http:// or https://' }, text: '', networkError: null };
        renderAuth(); return;
      }
      setApiBase(draft);
      VS.auth.baseDraft = apiBase();
      VS.auth.error = null;
      setSession(null);
      renderAuth();
      runHealthCheck();
    }
    document.getElementById('auth-apply-base').addEventListener('click', applyBase);
    document.getElementById('auth-base').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyBase(); } });
    document.getElementById('auth-health-btn').addEventListener('click', function () { runHealthCheck(); });

    function runHealthCheck() {
      var target = apiBase();
      var dot = document.getElementById('auth-health-dot');
      var txt = document.getElementById('auth-health-text');
      var btn = document.getElementById('auth-health-btn');
      if (dot) dot.className = 'health-dot';
      if (txt) txt.textContent = 'Checking ' + target + ' …';
      if (btn) btn.disabled = true;
      checkHealth(target, function (state, status) {
        if (target !== apiBase()) return;
        VS.auth.health = state;
        var d = document.getElementById('auth-health-dot');
        var t = document.getElementById('auth-health-text');
        var b = document.getElementById('auth-health-btn');
        if (d) d.className = 'health-dot' + (state === 'ok' ? ' ok' : ' bad');
        if (t) t.textContent = state === 'ok' ? 'API reachable — /health returned ' + status : 'API not reachable at ' + target + ' (' + (status || 'network error') + ')';
        if (b) b.disabled = false;
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Shell, navigation & router
  // ---------------------------------------------------------------------------
  var VIEW_META = {
    wallet: { title: 'Wallet & Ledger', sub: 'EGP balances, card / agent top-ups and the wallet ledger' },
    inquiry: { title: 'Bill Inquiry', sub: 'Browse active billers, validate subscriber inputs and create a quote' },
    pay: { title: 'Pay Bill', sub: 'Execute a quote with an Idempotency-Key and inspect the exact outcome' },
    timeline: { title: 'Payment Status & Timeline', sub: 'Authoritative payment record, lifecycle transitions, ledger entries and callbacks' },
    support: { title: 'Support & Admin', sub: 'Role-gated tools: payment lookup, account block, settlement import, audit & reports' },
    account: { title: 'Account & Session', sub: 'Signed-in identity, access token countdown and API connection' },
  };
  var NAV_ICONS = { wallet: 'wallet', inquiry: 'search', pay: 'send', timeline: 'clock', support: 'shield', account: 'user' };

  function availableTools() {
    return hasRole('SUPPORT', 'ADMIN', 'FINANCE_ANALYST', 'AUDITOR');
  }
  function navLink(route, label, count) {
    return '<button type="button" class="nav-link' + (activeView === route ? ' active' : '') + '" data-route="' + route + '">' + icon(NAV_ICONS[route] || 'list') + '<span>' + esc(label) + '</span>' + (count ? '<span class="nav-count">' + esc(count) + '</span>' : '') + '</button>';
  }

  function renderShell() {
    clearTimers();
    var acct = session.account;
    var initials = String(acct.fullName || acct.mobile || '?').split(/\s+/).map(function (s) { return s.charAt(0); }).join('').slice(0, 2).toUpperCase();
    var app = document.getElementById('app');
    app.innerHTML =
      '<div class="shell">' +
      '  <aside class="sidebar">' +
      '    <div class="brand"><span class="brand-mark">' + icon('bolt') + '</span><span class="brand-text"><strong>PayLink</strong><span>Bill payments</span></span></div>' +
      '    <nav class="nav" aria-label="Main">' +
      '      <div class="nav-group"><div class="nav-section-label">Payments</div>' +
             (canPayBills() ? navLink('wallet', 'Wallet & Ledger') : '') + navLink('inquiry', 'Bill Inquiry') + (canPayBills() ? navLink('pay', 'Pay Bill') : '') + navLink('timeline', 'Payment Timeline') +
      '      </div>' +
      '      <div class="nav-group"><div class="nav-section-label">Account</div>' + navLink('account', 'Account & Session') + '</div>' +
      (availableTools() ? '      <div class="nav-group"><div class="nav-section-label">Tools</div>' + navLink('support', 'Support & Admin') + '</div>' : '') +
      '      <div class="nav-group"><div class="nav-section-label">Company (demo)</div><a class="nav-link" href="./company.html">' + icon('building') + '<span>Company Portal</span></a></div>' +
      '    </nav>' +
      '    <div class="sidebar-footer">' +
      '      <div class="health-line"><span class="health-dot" id="sb-health-dot"></span><span id="sb-health-text">Checking API…</span></div>' +
      '      <div class="small" style="font-size:11.5px">API <code>' + esc(apiBase()) + '</code></div>' +
      '      <a href="' + attr(apiBase() + '/docs') + '" target="_blank" rel="noopener">Swagger docs ↗</a>' +
      '    </div>' +
      '  </aside>' +
      '  <div class="main">' +
      '    <header class="topbar">' +
      '      <div class="topbar-title"><h1 id="topbar-title">' + esc(VIEW_META[activeView].title) + '</h1><p id="topbar-sub">' + esc(VIEW_META[activeView].sub) + '</p></div>' +
      '      <div class="topbar-right">' +
      '        <span class="api-pill" title="API base URL"><span class="health-dot" id="top-health-dot"></span><code>' + esc(apiBase()) + '</code></span>' +
      '        <span class="token-pill ok" id="token-pill" title="Access token status"></span>' +
      '        <div class="user-chip" title="' + attr(acct.fullName + ' · ' + acct.role + ' · #' + acct.id) + '"><span class="avatar">' + esc(initials) + '</span><span class="user-meta"><strong>' + esc(acct.fullName) + '</strong><span>' + esc(acct.role) + '</span></span></div>' +
      '        <button type="button" class="btn btn-secondary btn-sm" id="btn-logout">' + icon('logout') + 'Logout</button>' +
      '      </div>' +
      '    </header>' +
      '    <main class="content"><div class="view" id="view"></div></main>' +
      '  </div>' +
      '</div>';

    Array.prototype.forEach.call(app.querySelectorAll('[data-route]'), function (b) {
      b.addEventListener('click', function () { window.location.hash = '#/' + b.getAttribute('data-route'); });
    });
    document.getElementById('btn-logout').addEventListener('click', doLogout);

    checkHealth(apiBase(), function (state) {
      ['sb-health-dot', 'top-health-dot'].forEach(function (id) {
        var d = document.getElementById(id);
        if (d) d.className = 'health-dot' + (state === 'ok' ? ' ok' : ' bad');
      });
      var t = document.getElementById('sb-health-text');
      if (t) t.textContent = state === 'ok' ? 'API healthy' : 'API unreachable';
    });

    updateTokenPill();
    timers.push(setInterval(updateTokenPill, 1000));
    timers.push(setInterval(function () { checkHealth(apiBase(), function (state) {
      var d = document.getElementById('top-health-dot'); if (d) d.className = 'health-dot' + (state === 'ok' ? ' ok' : ' bad');
      var s = document.getElementById('sb-health-dot'); if (s) s.className = 'health-dot' + (state === 'ok' ? ' ok' : ' bad');
      var t = document.getElementById('sb-health-text'); if (t) t.textContent = state === 'ok' ? 'API healthy' : 'API unreachable';
    }); }, 30000));
  }

  var refreshing = false;
  function updateTokenPill() {
    var pill = document.getElementById('token-pill');
    if (!pill || !session) return;
    var left = secondsLeft();
    var cls = left > 90 ? 'ok' : left > 0 ? 'warn' : 'expired';
    pill.className = 'token-pill ' + cls;
    pill.innerHTML = '<span class="dot" style="width:6px;height:6px;border-radius:50%;background:currentColor"></span>' +
      (left > 0 ? 'Token ' + Math.floor(left / 60) + 'm ' + pad2(left % 60) + 's' : 'Token expired') +
      (refreshing ? ' · refreshing…' : '');
    pill.title = session.expiresAt ? 'Access token expires at ' + fmtDateTime(session.expiresAt) : '';
    if (left === 0 && session.refreshToken && !refreshing) {
      refreshing = true;
      refreshSession().then(function (ok) {
        refreshing = false;
        if (ok) { var p = document.getElementById('token-pill'); if (p) p.classList.add('ok'); toast('Access token refreshed'); updateTokenPill(); }
        else { toast('Session expired — please log in again'); }
      });
    }
  }

  function sessionExpired() {
    if (!session || !document.getElementById('view')) return;
    clearTimers();
    setSession(null);
    resetWalletState();
    resetVerificationState();
    VS.auth.tab = 'login'; VS.auth.error = null;
    VS.auth.notice = { kind: 'warning', title: 'Session expired', message: 'Your access and refresh tokens are no longer valid. Please log in again.' };
    window.location.hash = '#/login';
    route();
  }

  function doLogout() {
    var btn = document.getElementById('btn-logout');
    setLoading(btn, true);
    var rt = session ? session.refreshToken : undefined;
    api('/auth/logout', { method: 'POST', body: rt ? { refreshToken: rt } : {} }).then(function () {
      setLoading(btn, false);
      clearTimers();
      setSession(null);
      VS.auth.tab = 'login'; VS.auth.error = null;
      VS.auth.notice = { kind: 'info', title: 'Signed out', message: 'Your refresh token was revoked on the server (POST /auth/logout).' };
      resetWalletState(); resetVerificationState(); VS.inquiry.quote = null; VS.pay.result = null; VS.timeline.result = null; VS.support.lookup = null;
      window.location.hash = '#/login';
      route();
    });
  }

  function resetVerificationState() {
    VS.verification = { request: null, loaded: false, error: null, busy: false, note: '', notice: null };
  }

  function currentRoute() {
    var h = String(window.location.hash || '').replace(/^#\/?/, '').split('?')[0];
    if (!VIEW_META[h]) return '';
    return h;
  }

  function route() {
    // The Company Portal is a separate page (ui/company.html), not an SPA route.
    var rawHash = String(window.location.hash || '');
    if (rawHash === '#/biller' || rawHash === '#/company') { window.location.replace('company.html'); return; }
    if (!isLoggedIn()) { renderAuth(); return; }
    var r = currentRoute();
    if (!r || r === 'login') {
      var fallback = availableTools() ? 'support' : (canPayBills() ? 'wallet' : 'account');
      if (window.location.hash !== '#/' + fallback) { window.location.hash = '#/' + fallback; return; }
      r = fallback;
    }
    if (r === 'support' && !availableTools()) { window.location.hash = '#/account'; return; }
    // Wallet and Pay Bill are CUSTOMER/AGENT-only screens: staff roles never see them (no nav link, no page).
    if ((r === 'wallet' || r === 'pay') && !canPayBills()) {
      window.location.hash = availableTools() ? '#/support' : '#/account';
      return;
    }
    var shellExists = !!document.getElementById('view') && !!document.getElementById('btn-logout');
    if (!shellExists || activeView === '') {
      var prev = activeView;
      activeView = r;
      renderShell();
    } else if (activeView !== r) {
      activeView = r;
      var title = document.getElementById('topbar-title'), sub = document.getElementById('topbar-sub');
      if (title) title.textContent = VIEW_META[r].title;
      if (sub) sub.textContent = VIEW_META[r].sub;
      Array.prototype.forEach.call(document.querySelectorAll('.nav-link'), function (b) {
        b.classList.toggle('active', b.getAttribute('data-route') === r);
      });
    }
    renderView(r);
  }

  function clearViewTimers() { viewTimers.forEach(function (t) { clearInterval(t); }); viewTimers = []; }
  function renderView(r) {
    var host = document.getElementById('view');
    if (!host) return;
    clearViewTimers();
    stopAutoRefresh();
    skipFormSync = null;
    host.innerHTML = '';
    if (r === 'wallet') {
      renderWallet(host);
      // Opening Wallet & Ledger always re-checks the balance in the background: payments,
      // biller callbacks/refunds (Company Portal) and top-ups elsewhere move the numbers.
      if (('balance' in VS.wallet) && !VS.wallet.loading) loadWallet(host, false, true);
    }
    else if (r === 'inquiry') renderInquiry(host);
    else if (r === 'pay') renderPay(host);
    else if (r === 'timeline') renderTimeline(host);
    else if (r === 'support') renderSupport(host);
    else renderAccount(host);
  }

  // ---------------------------------------------------------------------------
  // Account view
  // ---------------------------------------------------------------------------
  function verificationPanelBodyHtml() {
    var v = VS.verification;
    if (v.error) return errorBanner(v.error, 'Verification request failed');
    if (v.notice) return bannerHtml('success', 'Verification', v.notice);
    if (!v.loaded) return loadingBlock('Loading verification status…');
    var r = v.request || { status: 'NONE' };
    var status = String(r.status || 'NONE').toUpperCase();
    if (status === 'PENDING') {
      return '<div class="row-wrap"><span class="badge badge-warning"><span class="dot"></span>Pending review</span><span class="small muted">requested ' + esc(fmtDateTime(r.requestedAt)) + '</span></div>' +
        (r.note ? '<div class="hint">Your note: ' + esc(r.note) + '</div>' : '') +
        '<div class="hint">An admin will approve or decline this request. Your limits stay Basic until it is approved.</div>';
    }
    if (status === 'APPROVED' || status === 'ALREADY_VERIFIED') {
      return '<div class="row-wrap"><span class="badge badge-success"><span class="dot"></span>Verified</span><span class="small muted">' + (r.decidedAt ? esc(fmtDateTime(r.decidedAt)) : '') + '</span></div>' +
        '<div class="hint">Your account has the Verified limits (daily payment 30,000 EGP, daily top-up 100,000 EGP).</div>';
    }
    if (status === 'DECLINED') {
      return '<div class="row-wrap"><span class="badge badge-danger"><span class="dot"></span>Request declined</span><span class="small muted">' + esc(fmtDateTime(r.decidedAt)) + '</span></div>' +
        (r.decisionReason ? '<div class="hint">Reason: ' + esc(r.decisionReason) + '</div>' : '') +
        '<div class="field"><label for="vf-note">Note (optional)</label><input id="vf-note" value="' + attr(v.note || '') + '" placeholder="Anything the admin should know" maxlength="500" /><div class="hint">You can send a new request.</div></div>' +
        '<div class="form-actions"><button type="button" class="btn btn-primary btn-sm" id="vf-request"' + (v.busy ? ' disabled' : '') + '>' + icon('shield') + 'Request Verified upgrade again</button></div>';
    }
    return '<div class="row-wrap"><span class="badge badge-outline"><span class="dot"></span>Basic</span><span class="small muted">No request yet</span></div>' +
      '<div class="field"><label for="vf-note">Note (optional)</label><input id="vf-note" value="' + attr(v.note || '') + '" placeholder="e.g. National ID ready for review" maxlength="500" /><div class="hint">An admin reviews the request and either verifies the account or declines it with a reason.</div></div>' +
      '<div class="form-actions"><button type="button" class="btn btn-primary btn-sm" id="vf-request"' + (v.busy ? ' disabled' : '') + '>' + icon('shield') + 'Request Verified upgrade</button></div>';
  }

  function verificationPanelHtml() {
    return '<section class="panel" id="vf-panel"><div class="panel-head"><div><div class="panel-title">' + icon('shield') + ' Verification level</div><div class="panel-sub"><code>POST /accounts/me/verification-request</code> · Basic → Verified by admin review.</div></div></div>' +
      '<div class="panel-body">' + verificationPanelBodyHtml() + '</div></section>';
  }

  function refreshVerificationPanel() {
    var panel = document.getElementById('vf-panel');
    if (!panel) return;
    panel.innerHTML = '<div class="panel-head"><div><div class="panel-title">' + icon('shield') + ' Verification level</div><div class="panel-sub"><code>POST /accounts/me/verification-request</code> · Basic → Verified by admin review.</div></div></div>' +
      '<div class="panel-body">' + verificationPanelBodyHtml() + '</div>';
    bindVerificationPanel();
  }

  function loadMyVerification() {
    var v = VS.verification;
    if (v.loaded || v.busy) return;
    v.busy = true;
    api('/accounts/me/verification-request').then(function (res) {
      v.busy = false; v.loaded = true;
      if (!res.ok) v.error = res; else { v.request = res.data; v.error = null; }
      refreshVerificationPanel();
    });
  }

  function bindVerificationPanel() {
    var v = VS.verification;
    var btn = document.getElementById('vf-request');
    if (btn) btn.addEventListener('click', function () {
      v.note = trimmed('vf-note');
      v.busy = true; v.error = null; v.notice = null;
      refreshVerificationPanel();
      api('/accounts/me/verification-request', { method: 'POST', body: { note: v.note || undefined } }).then(function (res) {
        v.busy = false; v.loaded = true;
        if (!res.ok) v.error = res; else { v.request = res.data; v.error = null; v.notice = 'Request sent to the admin review queue.'; }
        refreshVerificationPanel();
      });
    });
  }

  function renderAccount(host) {
    var acct = session.account;
    var left = secondsLeft();
    var total = Number(session.expiresIn) || 900;
    var pct = Math.max(0, Math.min(100, Math.round((left / total) * 100)));
    host.innerHTML =
      '<div class="grid grid-2">' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title">Signed-in account ' + roleBadge(acct.role) + '</div><div class="panel-sub">Returned by the auth endpoint and stored with the session.</div></div></div>' +
      '    <div class="panel-body">' +
      '      <div class="meta-grid">' +
             kv('Account ID', acct.id, true) + kv('Full name', acct.fullName) + kv('Mobile', acct.mobile, true) + kv('Role', acct.role) +
             kv('Verification level', acct.verificationLevel) + kv('Status', acct.status) + kv('Created at', fmtDateTime(acct.createdAt)) +
      '      </div>' +
      '      <hr class="divider" />' +
      '      <div class="token-status-card">' +
      '        <div><div class="meta-label">Access token expires in</div><div class="token-big" id="acct-countdown">' + (left > 0 ? Math.floor(left / 60) + 'm ' + pad2(left % 60) + 's' : 'Expired') + '</div></div>' +
      '        <div style="flex:1 1 160px;min-width:140px"><div class="progress"><span id="acct-progress" style="width:' + pct + '%"></span></div><div class="hint" style="margin-top:5px">' + esc(Math.round((left / Math.max(total, 1)) * 100)) + '% of ' + total + 's lifetime</div></div>' +
      '        <div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" id="acct-refresh">' + icon('refresh') + 'Refresh now</button><button type="button" class="btn btn-danger-soft btn-sm" id="acct-logout">' + icon('logout') + 'Logout</button></div>' +
      '      </div>' +
      '      <div id="acct-msg"></div>' +
      '      <div class="hint">The access token is sent as <code>Authorization: Bearer &lt;token&gt;</code> on every authenticated call. When it expires the UI calls <code>POST /auth/refresh</code> with the rotating refresh token; if that fails you are returned to the login screen.</div>' +
      '    </div>' +
      '    <div class="panel-foot">Tokens and account info are persisted in this browser\'s localStorage until you log out.</div>' +
      '  </section>' +
      '  <div class="stack">' +
      (role() === 'CUSTOMER' ? verificationPanelHtml() : '') +
      '    <section class="panel"><div class="panel-head"><div class="panel-title">API connection</div></div>' +
      '      <div class="panel-body">' +
      '        <div class="field"><label for="acct-base">API base URL</label><div class="input-row"><input id="acct-base" class="mono" type="url" value="' + attr(apiBase()) + '" spellcheck="false" /><button type="button" class="btn btn-secondary btn-sm" id="acct-apply-base">Apply</button></div><div class="hint">Default: <code>' + esc(defaultBase()) + '</code> (from <code>ui/config.js</code>). Changing it reloads the app session.</div></div>' +
      '        <div class="row-wrap"><a class="btn btn-secondary btn-sm" href="' + attr(apiBase() + '/docs') + '" target="_blank" rel="noopener">Open Swagger UI ↗</a><a class="btn btn-secondary btn-sm" href="' + attr(apiBase() + '/docs-json') + '" target="_blank" rel="noopener">OpenAPI JSON ↗</a><a class="btn btn-secondary btn-sm" href="' + attr(apiBase() + '/catalog/billers') + '" target="_blank" rel="noopener">Public biller catalog ↗</a></div>' +
      '      </div>' +
      '    </section>' +
      '    <section class="panel"><div class="panel-head"><div class="panel-title">What this demo covers</div></div>' +
      '      <div class="panel-body"><div class="cap-list">' +
      (canPayBills() ? '        <div class="cap-item"><div><strong>Wallet &amp; Ledger</strong><div class="muted">Available / held EGP balances, card top-up, agent cash top-up and paginated ledger history.</div></div>' + navJump('wallet', 'Open') + '</div>' : '') +
      '        <div class="cap-item"><div><strong>Bill Inquiry</strong><div class="muted">Active billers from <code>GET /catalog/billers</code>, dynamic fields and <code>POST /quotes</code>.</div></div>' + navJump('inquiry', 'Open') + '</div>' +
      (canPayBills() ? '        <div class="cap-item"><div><strong>Pay Bill</strong><div class="muted"><code>POST /payments</code> with editable <code>Idempotency-Key</code>, replay, and 200 / 202 / 422 / 409 handling.</div></div>' + navJump('pay', 'Open') + '</div>' : '') +
      '        <div class="cap-item"><div><strong>Payment Timeline</strong><div class="muted">Full lifecycle, transitions, ledger entries, callbacks and requery attempts by payment reference.</div></div>' + navJump('timeline', 'Open') + '</div>' +
      (availableTools() ? '        <div class="cap-item"><div><strong>Support &amp; Admin</strong><div class="muted">Role-gated tools: payment lookup, account block / unblock, settlement import, audit log and daily totals.</div></div>' + navJump('support', 'Open') + '</div>' : '') +
      '        <div class="cap-item"><div><strong>Company Portal (demo)</strong><div class="muted">Separate page: choose the company you work for, add companies, and accept or decline only that company\'s in-flight bills via a signed callback.</div></div><a class="btn btn-secondary btn-sm" href="./company.html">Open</a></div>' +
      '      </div></div>' +
      '    </section>' +
      '  </div>' +
      '</div>';

    var t = setInterval(function () {
      if (!session) return;
      var l = secondsLeft(); var tot = Number(session.expiresIn) || 900;
      var c = document.getElementById('acct-countdown'); if (c) c.textContent = l > 0 ? Math.floor(l / 60) + 'm ' + pad2(l % 60) + 's' : 'Expired';
      var p = document.getElementById('acct-progress'); if (p) p.style.width = Math.max(0, Math.min(100, Math.round((l / tot) * 100))) + '%';
    }, 1000);
    viewTimers.push(t);

    document.getElementById('acct-refresh').addEventListener('click', function (e) {
      var b = e.currentTarget; setLoading(b, true);
      refreshSession().then(function (ok) {
        setLoading(b, false);
        var m = document.getElementById('acct-msg');
        if (m) m.innerHTML = ok
          ? bannerHtml('success', 'Tokens rotated', 'POST /auth/refresh returned a new access + refresh token pair.')
          : bannerHtml('error', 'Refresh failed', 'The refresh token is invalid, revoked or expired. Log in again.');
        if (ok) updateTokenPill();
      });
    });
    document.getElementById('acct-logout').addEventListener('click', doLogout);
    document.getElementById('acct-apply-base').addEventListener('click', function () {
      var draft = trimmed('acct-base');
      if (draft && !/^https?:\/\/[^\s/]+/i.test(draft)) { toast('API base URL must start with http:// or https://'); return; }
      setApiBase(draft);
      clearTimers(); setSession(null); activeView = '';
      window.location.hash = '#/login';
      route();
    });

    if (role() === 'CUSTOMER') {
      loadMyVerification();
      bindVerificationPanel();
    }
  }
  function navJump(route, label) {
    return '<button type="button" class="btn btn-secondary btn-sm" data-jump="' + route + '">' + esc(label) + '</button>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-jump]') : null;
    if (b) { window.location.hash = '#/' + b.getAttribute('data-jump'); }
  });

  // ---------------------------------------------------------------------------
  // Money helpers (display only — the server owns exact decimal arithmetic)
  // ---------------------------------------------------------------------------
  function cents(str) {
    var s = String(str === null || str === undefined ? '0' : str).trim();
    var neg = s.charAt(0) === '-'; if (neg) s = s.slice(1);
    var parts = s.split('.');
    var whole = parseInt(parts[0] || '0', 10) || 0;
    var frac = String(parts[1] || '').replace(/[^0-9]/g, '');
    frac = (frac + '00').slice(0, 2);
    var c = whole * 100 + (parseInt(frac, 10) || 0);
    return neg ? -c : c;
  }
  function fmtCents(c) {
    var neg = c < 0; var a = Math.abs(c);
    return (neg ? '-' : '') + Math.floor(a / 100) + '.' + pad2(a % 100);
  }
  function egp(str) { return String(str === null || str === undefined || str === '' ? '—' : str) + ' EGP'; }
  // Ledger API amounts may already carry a sign (e.g. "-51.00" DEBIT). Avoid double signs like "--51.00".
  function signedAmount(amount, direction) {
    var s = String(amount === null || amount === undefined ? '' : amount);
    if (/^[+-]/.test(s)) return s;
    return (String(direction || '').toUpperCase() === 'DEBIT' ? '-' : '+') + s;
  }
  function canPayBills() { return hasRole('CUSTOMER', 'AGENT'); }
  function lockedRoleHtml(title, detail) {
    return '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('lock') + ' ' + esc(title) + '</div><div class="panel-sub">This screen is not available for the <strong>' + esc(role()) + '</strong> role.</div></div><div class="panel-actions">' + roleBadge(role()) + '</div></div>' +
      '<div class="panel-body"><div class="locked-note">' + icon('lock') + '<div><strong>Role-restricted endpoint</strong>' + detail + '</div></div>' +
      '<div class="form-actions"><button type="button" class="btn btn-secondary btn-sm" data-jump="account">' + icon('user') + 'Go to Account & Session</button>' +
      (availableTools() ? '<button type="button" class="btn btn-primary btn-sm" data-jump="support">' + icon('shield') + 'Open Support & Admin</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-sm" id="lr-logout">' + icon('logout') + 'Logout to switch role</button></div>' +
      '</div><div class="panel-foot">Nothing was requested from the API. Log in with a CUSTOMER or AGENT account to use wallet, inquiry and payment screens.</div></section>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#lr-logout') : null;
    if (b) doLogout();
  });

  // ---------------------------------------------------------------------------
  // Wallet & Ledger view
  // ---------------------------------------------------------------------------
  VS.wallet.form = { amount: '', pan: '', key: uuid(), agentMobile: '', agentAmount: '', agentKey: uuid() };

  // One-shot guard: 'wallet' or 'pay'. When state was changed programmatically (e.g. "New key"
  // generated a fresh UUID, or a fresh key was pre-generated after an attempt) the stale inputs
  // still in the DOM must NOT be copied back over the new state during the next render.
  var skipFormSync = null;

  function syncWalletForm() {
    if (document.getElementById('tu-amount')) {
      VS.wallet.form.amount = trimmed('tu-amount');
      VS.wallet.form.pan = digits(val('tu-pan')) || val('tu-pan');
      VS.wallet.form.key = trimmed('tu-key');
      VS.wallet.form.agentMobile = trimmed('tu-agent-mobile');
      VS.wallet.form.agentAmount = trimmed('tu-agent-amount');
      VS.wallet.form.agentKey = trimmed('tu-agent-key');
    }
  }

  var walletSeq = 0;

  function resetWalletState() {
    walletSeq++;
    VS.wallet.error = null; VS.wallet.result = null; VS.wallet.resultType = 'card';
    VS.wallet.page = 1; VS.wallet.loading = false;
    delete VS.wallet.balance; delete VS.wallet.history; delete VS.wallet.historyError;
    VS.wallet.form = { amount: '', pan: '', key: uuid(), agentMobile: '', agentAmount: '', agentKey: uuid() };
  }
  function walletOnScreen() { return activeView === 'wallet' && !!document.getElementById('view'); }

  // Remember which control (and caret) had focus inside the view so a background re-render
  // of the wallet does not interrupt typing.
  function captureViewFocus() {
    var view = document.getElementById('view');
    var el = document.activeElement;
    if (!view || !el || !el.id || !view.contains(el)) return null;
    var start = null, end = null;
    try { if (typeof el.selectionStart === 'number') { start = el.selectionStart; end = el.selectionEnd; } } catch (e) { /* control has no caret */ }
    return { id: el.id, start: start, end: end };
  }
  function restoreViewFocus(focus) {
    if (!focus) return;
    var el = document.getElementById(focus.id);
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
      if (focus.start !== null && typeof el.setSelectionRange === 'function') el.setSelectionRange(focus.start, focus.end);
    } catch (e) { /* ignore */ }
  }

  // Loads GET /wallets/me + the current history page into VS.wallet.
  //  - explicit (`silent` false): shows the loading state and reports errors on screen;
  //  - silent: background refresh after a payment, after another tab records a decision,
  //    and every time Wallet & Ledger is opened.
  // A response that arrives after the user left the wallet screen only updates the cache,
  // so it can never overwrite whichever screen is showing now.
  function loadWallet(host, rerender, silent) {
    if (!canPayBills() || !isLoggedIn()) { renderWallet(host); return; }
    var seq = ++walletSeq;
    if (!silent) { VS.wallet.loading = true; if (rerender) renderWallet(host); }
    Promise.all([
      api('/wallets/me'),
      api('/wallets/me/history?page=' + VS.wallet.page + '&limit=20'),
    ]).then(function (results) {
      if (seq !== walletSeq) return; // a newer wallet request superseded this one
      VS.wallet.loading = false;
      var bal = results[0], hist = results[1];
      if (silent) {
        if (!bal.ok || !hist.ok) return; // keep the last known numbers; the next visit retries
        VS.wallet.error = null;
        VS.wallet.balance = bal.data;
        VS.wallet.history = hist.data;
        VS.wallet.historyError = null;
        if (walletOnScreen()) {
          var focus = captureViewFocus();
          renderWallet(host);
          restoreViewFocus(focus);
        }
        return;
      }
      if (!walletOnScreen()) {
        if (bal.ok) { VS.wallet.error = null; VS.wallet.balance = bal.data; }
        if (hist.ok) { VS.wallet.history = hist.data; VS.wallet.historyError = null; }
        return;
      }
      if (!bal.ok) { VS.wallet.error = bal; VS.wallet.balance = null; renderWallet(host); return; }
      VS.wallet.error = null;
      VS.wallet.balance = bal.data;
      if (hist.ok) { VS.wallet.history = hist.data; VS.wallet.historyError = null; }
      else { VS.wallet.historyError = hist; VS.wallet.history = null; }
      renderWallet(host);
    });
  }

  // Background wallet refresh: called after each payment result and when another tab
  // (the Company Portal page) records a biller decision, so Wallet & Ledger shows the new
  // available / held amounts without anyone pressing "Refresh balance & ledger".
  function refreshWalletInBackground() {
    if (!canPayBills() || !isLoggedIn()) return;
    loadWallet(document.getElementById('view'), false, true);
  }

  function renderWallet(host) {
    if (!canPayBills()) {
      host.innerHTML = '<div class="view">' + lockedRoleHtml('Wallet & Ledger',
        'Wallets belong to <strong>CUSTOMER</strong> and <strong>AGENT</strong> accounts only. <code>GET /wallets/me</code>, <code>GET /wallets/me/history</code> and <code>POST /topups/card</code> are role-restricted on the API, so the UI does not request them for your role.</div>') + '</div>';
      return;
    }
    if (skipFormSync === 'wallet') skipFormSync = null; else syncWalletForm();
    if (!('balance' in VS.wallet) && !VS.wallet.loading) {
      host.innerHTML = '<section class="panel">' + loadingBlock('Loading wallet…') + '</section>';
      loadWallet(host);
      return;
    }
    var w = VS.wallet;
    var b = w.balance;
    var hist = w.history;
    var form = w.form;
    var isAgent = role() === 'AGENT';
    var totalCents = b ? cents(b.available) + cents(b.held) : 0;

    var statsHtml = b
      ? '<div class="stats">' +
        '  <div class="stat"><div class="stat-label">Available</div><div class="stat-value">' + esc(b.available) + '<small>EGP</small></div><div class="stat-meta">Spendable balance</div></div>' +
        '  <div class="stat held"><div class="stat-label">Held</div><div class="stat-value">' + esc(b.held) + '<small>EGP</small></div><div class="stat-meta">Reserved for in-flight payments</div></div>' +
        '  <div class="stat total"><div class="stat-label">Total</div><div class="stat-value">' + esc(fmtCents(totalCents)) + '<small>EGP</small></div><div class="stat-meta">Wallet #' + esc(b.walletId) + ' · ' + esc(b.currency) + '</div></div>' +
        '</div>'
      : '';

    var rows = '';
    if (hist && hist.data && hist.data.length) {
      rows = '<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Type</th><th>Bucket</th><th>Reference</th><th>Payment</th><th class="num">Amount</th></tr></thead><tbody>' +
        hist.data.map(function (e) {
          var amtCls = e.direction === 'CREDIT' ? 'color:#15803d' : 'color:#b91c1c';
          return '<tr>' +
            '<td class="nowrap small">' + esc(fmtDateTime(e.createdAt)) + '</td>' +
            '<td><span class="badge badge-neutral badge-sm">' + esc(e.type) + '</span></td>' +
            '<td class="small">' + esc(e.bucket) + '</td>' +
            '<td class="mono">' + esc(e.reference || '—') + '</td>' +
            '<td>' + (e.paymentStatus ? statusBadge(e.paymentStatus, true) : '<span class="muted small">—</span>') + '</td>' +
            '<td class="num" style="' + amtCls + ';font-weight:700">' + esc(signedAmount(e.amount, e.direction)) + ' <span class="muted small">' + esc(e.currency || 'EGP') + '</span></td>' +
            '</tr>';
        }).join('') + '</tbody></table></div>';
    } else if (w.historyError) {
      rows = errorBanner(w.historyError, 'Ledger history failed');
    } else if (w.error) {
      rows = emptyBlock('Ledger history unavailable', 'The history request was not made because the wallet request failed. See the error above.', 'list');
    } else if (hist) {
      rows = emptyBlock('No ledger entries yet', 'Top up your wallet or pay a bill and the append-only ledger entries will appear here.', 'list');
    } else {
      rows = loadingBlock('Loading ledger history…');
    }

    var pager = hist ? '<div class="row-between"><span class="small muted">Page ' + esc(hist.page) + ' · ' + hist.data.length + ' rows · limit ' + esc(hist.limit) + '</span>' +
      '<div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" id="hist-prev"' + (hist.page <= 1 ? ' disabled' : '') + '>← Previous</button><button type="button" class="btn btn-secondary btn-sm" id="hist-next"' + (!hist.hasNext ? ' disabled' : '') + '>Next →</button></div></div>' : '';

    var resultHtml = '';
    if (w.result) {
      var r = w.result.data || {};
      if (w.resultType === 'card') {
        resultHtml = '<div class="result-card success"><div class="result-head"><div class="result-title">' + icon('check') + 'Top-up credited <span class="badge badge-success badge-sm">HTTP ' + esc(w.result.status) + '</span></div></div>' +
          '<div class="meta-grid">' + kv('Reference', r.reference, true) + kv('Amount', egp(r.amount)) + kv('Card', r.cardLast4 ? '•••• ' + r.cardLast4 : undefined) + kv('New available balance', egp(r.availableBalance)) + kv('Wallet', r.walletId, true) + kv('Created at', fmtDateTime(r.createdAt)) + '</div></div>';
      } else {
        resultHtml = '<div class="result-card success"><div class="result-head"><div class="result-title">' + icon('check') + 'Agent cash top-up posted <span class="badge badge-success badge-sm">HTTP ' + esc(w.result.status) + '</span></div></div>' +
          '<div class="meta-grid">' + kv('Reference', r.reference, true) + kv('Amount', egp(r.amount)) + kv('Customer wallet', r.customerWalletId, true) + kv('Customer available', egp(r.customerAvailableBalance)) + kv('Agent wallet', r.agentWalletId, true) + kv('Agent available', egp(r.agentAvailableBalance)) + kv('Created at', fmtDateTime(r.createdAt)) + '</div></div>';
      }
    }

    host.innerHTML =
      '<div class="view">' +
      (w.error ? errorBanner(w.error) : '') +
      '  <div class="row-between"><div class="row-wrap">' + (b ? '<span class="badge badge-success"><span class="dot"></span>Wallet #' + esc(b.walletId) + '</span>' : '') + '</div>' +
      '    <button type="button" class="btn btn-secondary btn-sm" id="wallet-refresh">' + icon('refresh') + 'Refresh balance &amp; ledger</button></div>' +
      statsHtml +
      '  <div class="grid grid-wallet">' +
      '    <section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('list') + 'Ledger history</div><div class="panel-sub">From <code>GET /wallets/me/history</code> — append-only ledger entries, newest first as returned by the API.</div></div></div>' +
      '      <div class="panel-body">' + rows + pager +
      '      </div>' +
      '    </section>' +
      '    <div class="stack">' +
      resultHtml +
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('card') + 'Top up by card</div><div class="panel-sub"><code>POST /topups/card</code> with <code>Idempotency-Key</code>. The PAN is never stored by the backend — only the last 4 digits are returned.</div></div></div>' +
      '        <div class="panel-body">' +
      '          <form class="form" id="card-form" novalidate>' +
      '            <div class="form-grid cols-2">' +
             fieldHtml('tu-amount', 'Amount (EGP)', { value: form.amount, placeholder: '100.00', inputmode: 'decimal', required: true, hint: 'Decimal string, up to 2 decimal places.' }) +
             fieldHtml('tu-pan', 'Card number (PAN)', { value: form.pan, placeholder: '4111111111111111', mono: true, inputmode: 'numeric', required: true, hint: '12–19 digits. Must be one of the API\'s test PANs, e.g. <code>4111111111111111</code> or <code>5500000000000004</code>.' }) +
      '            </div>' +
             fieldHtml('tu-key', 'Idempotency-Key', { value: form.key, mono: true, required: true, hint: 'Auto-generated UUID. Reuse the same key to safely retry the same top-up; the API replays the cached result.' }) +
      '            <div class="form-actions"><button type="submit" class="btn btn-primary" id="card-submit">' + icon('plus') + 'Top up wallet</button><button type="button" class="btn btn-ghost btn-sm" id="card-newkey">New key</button></div>' +
      '          </form>' +
      '          <div class="hint">The backend enforces velocity, daily top-up limits and test cards; any rejection is shown verbatim in a banner above.</div>' +
      '        </div>' +
      '      </section>' +
      (isAgent ?
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('users') + 'Agent cash top-up for a customer</div><div class="panel-sub"><code>POST /topups/agent-cash</code> — debits your agent wallet and credits the customer wallet. AGENT role only.</div></div></div>' +
      '        <div class="panel-body">' +
      '          <form class="form" id="agent-form" novalidate>' +
      '            <div class="form-grid cols-2">' +
             fieldHtml('tu-agent-mobile', 'Customer mobile', { value: form.agentMobile, placeholder: '01xxxxxxxxx', inputmode: 'tel', required: true }) +
             fieldHtml('tu-agent-amount', 'Amount (EGP)', { value: form.agentAmount, placeholder: '50.00', inputmode: 'decimal', required: true }) +
      '            </div>' +
             fieldHtml('tu-agent-key', 'Idempotency-Key', { value: form.agentKey, mono: true, required: true }) +
      '            <div class="form-actions"><button type="submit" class="btn btn-primary" id="agent-submit">' + icon('users') + 'Post cash top-up</button><button type="button" class="btn btn-ghost btn-sm" id="agent-newkey">New key</button></div>' +
      '          </form>' +
      '        </div>' +
      '      </section>'
      : '      <div class="locked-note">' + icon('lock') + '<div><strong>Agent cash top-up</strong><code>POST /topups/agent-cash</code> is restricted to the AGENT role. Your current role is ' + roleBadge(role(), true) + '.</div></div>') +
      '    </div>' +
      '  </div>' +
      '</div>';

    // Events
    document.getElementById('wallet-refresh').addEventListener('click', function () { loadWallet(host, true); });
    var prev = document.getElementById('hist-prev'), next = document.getElementById('hist-next');
    if (prev) prev.addEventListener('click', function () { if (VS.wallet.page > 1) { VS.wallet.page--; loadWallet(host, true); } });
    if (next) next.addEventListener('click', function () { VS.wallet.page++; loadWallet(host, true); });

    var cardForm = document.getElementById('card-form');
    cardForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      syncWalletForm();
      var amount = VS.wallet.form.amount, pan = digits(VS.wallet.form.pan), key = VS.wallet.form.key;
      VS.wallet.error = null; VS.wallet.result = null;
      if (!amount || !pan || !key) { VS.wallet.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'Amount, card number and Idempotency-Key are required.' } }; renderWallet(host); return; }
      var btn = document.getElementById('card-submit'); setLoading(btn, true);
      api('/topups/card', { method: 'POST', body: { amount: amount, pan: pan }, idempotencyKey: key }).then(function (res) {
        setLoading(btn, false);
        if (!res.ok) { VS.wallet.error = res; renderWallet(host); return; }
        VS.wallet.result = res; VS.wallet.resultType = 'card';
        VS.wallet.form = { amount: '', pan: '', key: uuid(), agentMobile: VS.wallet.form.agentMobile, agentAmount: VS.wallet.form.agentAmount, agentKey: VS.wallet.form.agentKey };
        skipFormSync = 'wallet';
        loadWallet(host);
      });
    });
    document.getElementById('card-newkey').addEventListener('click', function () {
      syncWalletForm(); VS.wallet.form.key = uuid(); skipFormSync = 'wallet'; renderWallet(host);
    });
    var agentForm = document.getElementById('agent-form');
    if (agentForm) {
      agentForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        syncWalletForm();
        var mobile = VS.wallet.form.agentMobile, amount = VS.wallet.form.agentAmount, key = VS.wallet.form.agentKey;
        VS.wallet.error = null; VS.wallet.result = null;
        if (!mobile || !amount || !key) { VS.wallet.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'Customer mobile, amount and Idempotency-Key are required.' } }; renderWallet(host); return; }
        var btn = document.getElementById('agent-submit'); setLoading(btn, true);
        api('/topups/agent-cash', { method: 'POST', body: { customerMobile: mobile, amount: amount }, idempotencyKey: key }).then(function (res) {
          setLoading(btn, false);
          if (!res.ok) { VS.wallet.error = res; renderWallet(host); return; }
          VS.wallet.result = res; VS.wallet.resultType = 'agent';
          VS.wallet.form.agentMobile = ''; VS.wallet.form.agentAmount = ''; VS.wallet.form.agentKey = uuid();
          skipFormSync = 'wallet';
          loadWallet(host);
        });
      });
      document.getElementById('agent-newkey').addEventListener('click', function () {
        syncWalletForm(); VS.wallet.form.agentKey = uuid(); skipFormSync = 'wallet'; renderWallet(host);
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Bill Inquiry view
  // ---------------------------------------------------------------------------
  VS.inquiry.values = {};

  function serviceNeedsAmount(biller, service) {
    var kind = service && service.serviceKind ? String(service.serviceKind).toUpperCase() : '';
    if (kind === 'MOBILE_TOPUP' || kind === 'TOPUP') return 'required';
    if (biller && String(biller.billerType).toUpperCase() === 'BATCH') return 'optional';
    var fields = (service && service.inputFields) || [];
    for (var i = 0; i < fields.length; i++) {
      if (String(fields[i].name).toLowerCase() === 'requestedamount') return fields[i].required ? 'required' : 'optional';
    }
    // Percentage/tiered fees depend on the principal, and catalog-added billers
    // may not have a live inquiry, so let the customer supply the amount.
    var strategy = String((biller && biller.feeStrategyType) || '').toUpperCase();
    if (strategy === 'PERCENT_MIN' || strategy === 'PERCENTAGE' || strategy === 'TIERED') return 'optional';
    return 'none';
  }
  function currentService(biller, code) {
    if (!biller) return null;
    var list = biller.services || [];
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i];
    return list[0];
  }

  function loadInquiry(host) {
    VS.inquiry.loading = true;
    renderInquiry(host);
    Promise.all([api('/catalog/billers', { token: false }), api('/billers')]).then(function (rs) {
      VS.inquiry.loading = false;
      var cat = rs[0], authed = rs[1];
      if (!cat.ok) { VS.inquiry.billersError = cat; renderInquiry(host); return; }
      VS.inquiry.billersError = null;
      var feeByCode = {};
      if (authed.ok && authed.data && Array.isArray(authed.data.billers)) {
        authed.data.billers.forEach(function (b) { feeByCode[b.code] = b; });
      }
      VS.inquiry.billers = (cat.data || []).map(function (b) {
        var full = feeByCode[b.code] || {};
        return Object.assign({}, b, { active: full.active, feeStrategyType: full.feeStrategyType, feeConfig: full.feeConfig, authBillersError: authed.ok ? null : authed });
      });
      renderInquiry(host);
    });
  }

  function syncInquiryValues() {
    if (document.getElementById('inq-form')) {
      var biller = VS.inquiry.billers ? VS.inquiry.billers.filter(function (b) { return b.code === VS.inquiry.selected; })[0] : null;
      var svc = currentService(biller, VS.inquiry.serviceCode);
      var fields = (svc && svc.inputFields) || [];
      VS.inquiry.values = {};
      fields.forEach(function (f) { VS.inquiry.values[f.name] = trimmed('inq-f-' + f.name); });
      VS.inquiry.values.__requestedAmount = trimmed('inq-requestedAmount');
      VS.inquiry.values.__customerId = trimmed('inq-customerId');
      VS.inquiry.values.__serviceCode = val('inq-service');
    }
  }

  function quoteCardHtml(q, opts) {
    opts = opts || {};
    var quote = q.quote || {};
    var expired = quote.expiresAt ? new Date(quote.expiresAt).getTime() < Date.now() : false;
    return '<div class="quote-card">' +
      '<div class="quote-head"><div><h3>Quote <span class="mono">#' + esc(quote.quoteId) + '</span></h3><div class="small muted">' + esc((q.biller && q.biller.name) || quote.billerCode) + ' · ' + esc(q.serviceCode || quote.serviceCode || '—') + ' · ' + esc(quote.subscriberIdentifier) + '</div></div>' +
      (expired ? '<span class="badge badge-warning"><span class="dot"></span>Quote expired</span>' : '<span class="badge badge-success"><span class="dot"></span>Quote valid</span>') + '</div>' +
      '<div class="amount-list">' +
      '  <div class="amount-row"><span class="amount-label">Bill amount</span><span class="amount-value">' + esc(quote.billAmount) + ' ' + esc(quote.currency || 'EGP') + '</span></div>' +
      '  <div class="amount-row"><span class="amount-label">Quoted fee</span><span class="amount-value">' + esc(quote.quotedFee) + ' ' + esc(quote.currency || 'EGP') + '</span></div>' +
      '  <div class="amount-row total"><span class="amount-label">Total to pay</span><span class="amount-value">' + esc(quote.totalAmount) + ' ' + esc(quote.currency || 'EGP') + '</span></div>' +
      '</div>' +
      '<div class="meta-grid">' +
      kv('Quote ID', quote.quoteId, true) + kv('Biller', quote.billerCode || (q.biller && q.biller.code)) + kv('Service', q.serviceCode || quote.serviceCode) + kv('Subscriber', quote.subscriberIdentifier, true) +
      kv('Created at', fmtDateTime(quote.createdAt)) + kv('Expires at', fmtDateTime(quote.expiresAt)) +
      '</div>' +
      (opts.actions || '') +
      '</div>';
  }

  function renderInquiry(host) {
    syncInquiryValues();
    var st = VS.inquiry;
    if (!st.billers && !st.loading && !st.billersError) { loadInquiry(host); return; }
    var vals = st.values || {};
    var selected = st.selected ? (st.billers || []).filter(function (b) { return b.code === st.selected; })[0] : null;
    if (selected && !st.serviceCode && selected.services && selected.services.length) st.serviceCode = selected.services[0].code;
    var svc = currentService(selected, st.serviceCode);
    var fields = ((svc && svc.inputFields) || []).slice().sort(function (a, b) { return (a.displayOrder || 0) - (b.displayOrder || 0); });
    var amountMode = selected ? serviceNeedsAmount(selected, svc) : 'none';
    // Customers pay for themselves: their account mobile is the subscriber identifier,
    // so biller-specific subscriber fields (customerId / mobile / accountId / ...) are not shown.
    var isCustomer = role() === 'CUSTOMER';
    var accountMobile = (session && session.account && session.account.mobile) || '';

    var catalogHtml;
    if (st.billersError) catalogHtml = errorBanner(st.billersError, 'Could not load biller catalog');
    else if (!st.billers) catalogHtml = loadingBlock('Loading biller catalog…');
    else if (!st.billers.length) catalogHtml = emptyBlock('No active billers', 'GET /catalog/billers returned an empty list.', 'search');
    else {
      catalogHtml = '<div class="biller-grid">' + st.billers.map(function (b) {
        var fieldChips = [];
        (b.services || []).forEach(function (s) { (s.inputFields || []).forEach(function (f) { if (fieldChips.indexOf(f.name) === -1) fieldChips.push(f.name); }); });
        var feeNote = b.feeStrategyType ? 'Fee strategy: ' + b.feeStrategyType + (b.feeConfig ? ' · ' + short(JSON.stringify(b.feeConfig), 60) : '') : (b.authBillersError ? 'Fee info unavailable (' + errorInfo(b.authBillersError).message + ')' : '');
        return '<button type="button" class="biller-card' + (st.selected === b.code ? ' selected' : '') + '" data-biller="' + attr(b.code) + '">' +
          '<div class="biller-card-top"><span class="biller-code">' + esc(b.code) + '</span><span class="badge badge-info badge-sm">' + esc(b.billerType) + '</span></div>' +
          '<div class="biller-name">' + esc(b.name) + '</div>' +
          '<div class="biller-meta">' + (b.services || []).map(function (s) { return '<span class="badge badge-outline badge-sm">' + esc(s.code) + ' · ' + esc(s.name) + '</span>'; }).join('') + '</div>' +
          (fieldChips.length ? '<div class="field-list">' + fieldChips.map(function (f) { return '<span class="field-chip mono">' + esc(f) + '</span>'; }).join('') + '</div>' : '') +
          (feeNote ? '<div class="fee-note">' + esc(feeNote) + '</div>' : '') +
          '</button>';
      }).join('') + '</div>';
    }

    var fieldsHtml = '';
    if (selected) {
      var serviceOpts = (selected.services || []).map(function (s) { return { value: s.code, label: s.code + ' — ' + s.name + (s.serviceKind ? ' (' + s.serviceKind + ')' : '') }; });
      fieldsHtml += '<form class="form" id="inq-form" novalidate>' +
        (serviceOpts.length > 1 ? fieldHtml('inq-service', 'Service', { type: 'select', options: serviceOpts, value: svc ? svc.code : '' }) : '<input type="hidden" id="inq-service" value="' + attr(svc ? svc.code : '') + '" />') +
        '<div class="form-grid cols-2">' +
        (isCustomer
          ? fieldHtml('inq-subscriber-ro', 'Subscriber identifier', { value: accountMobile, mono: true, disabled: true, hint: 'Taken from your signed-in account (<code>' + esc(session.account.id) + '</code>) — no need to type a customer ID, mobile or account number.' })
          : fields.map(function (f) {
            var hint = '';
            if (f.validationRegex) hint += 'Pattern: <code>' + esc(f.validationRegex) + '</code>';
            if (f.dataType) hint += (hint ? ' · ' : '') + 'Type: ' + esc(f.dataType);
            return fieldHtml('inq-f-' + f.name, f.label || f.name, { value: vals[f.name] || '', mono: true, required: !!f.required, placeholder: f.validationRegex ? (f.label || f.name) : '', hint: hint });
          }).join('')) +
        (amountMode !== 'none' ? fieldHtml('inq-requestedAmount', 'Requested amount (EGP)', { value: vals.__requestedAmount || '', placeholder: '50.00', inputmode: 'decimal', mono: true, required: amountMode === 'required', optional: amountMode !== 'required', hint: amountMode === 'required' ? 'Required for this biller — the billed amount equals the amount you enter.' : 'Optional — defaults to the biller\'s own balance lookup when omitted.' }) : '') +
        (role() === 'AGENT' ? fieldHtml('inq-customerId', 'Customer account ID (agent quoting for a customer)', { value: vals.__customerId || '', placeholder: 'e.g. 7', mono: true, optional: true, hint: 'Only honoured for AGENT quotes; customers always quote for themselves.' }) : '') +
        '</div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary" id="inq-submit">' + icon('search') + 'Get quote</button><button type="button" class="btn btn-ghost btn-sm" id="inq-clear">Clear</button></div>' +
        '<div class="hint">Sends <code>POST /quotes</code> with <code>{ billerCode, serviceCode, subscriberIdentifier' + (amountMode !== 'none' ? ', requestedAmount' : '') + (role() === 'AGENT' ? ', customerId?' : '') + ' }</code>. ' + (isCustomer ? 'As a customer, <code>subscriberIdentifier</code> is your account mobile.' : 'Exactly one subscriber field is mapped to <code>subscriberIdentifier</code>.') + '</div>' +
        '</form>';
    }

    if (!canPayBills()) {
      host.innerHTML =
        '<div class="view">' +
        '  <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Active biller catalog (read-only)</div><div class="panel-sub">Live catalog from <code>GET /catalog/billers</code> — public, so it loads for every role.</div></div></div>' +
        '    <div class="panel-body">' + catalogHtml + '</div>' +
        '  </section>' +
        lockedRoleHtml('Bill Inquiry & quotes',
          '<code>POST /quotes</code> is restricted to <strong>CUSTOMER</strong> and <strong>AGENT</strong> accounts, so the subscriber form and quote request are disabled for your role. You can still inspect the active biller catalog above.</div>') +
        '</div>';
      return;
    }

    var resultHtml = '';
    if (st.error) resultHtml += errorBanner(st.error, 'Quote failed');
    if (st.quote) {
      resultHtml += quoteCardHtml(st.quote, {
        actions: '<div class="form-actions"><button type="button" class="btn btn-primary" id="inq-proceed">' + icon('send') + 'Proceed to Pay →</button><button type="button" class="btn btn-secondary btn-sm" id="inq-copy-quote">' + icon('copy') + 'Copy quote ID</button></div>',
      });
    } else if (!st.error) {
      resultHtml += '<div class="locked-note">' + icon('info') + '<div><strong>No quote yet</strong>Pick a biller' + (isCustomer ? '' : ', fill in the subscriber field') + (selected && amountMode === 'required' ? ' and the amount' : '') + ', then choose <em>Get quote</em>. The quote, bill amount, fee and total come straight from <code>POST /quotes</code>.</div></div>';
    }
    resultHtml += '<details class="disclosure"><summary>All 8 payment states used by this demo</summary><div class="disclosure-body"><div class="stack-sm">' + allStatesLegend() + '<div class="hint">States returned by the API and shown as badges across the Pay and Timeline screens.</div></div></div></details>';

    host.innerHTML =
      '<div class="view">' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Choose a biller</div><div class="panel-sub">Live catalog from <code>GET /catalog/billers</code> (public) with fee info from <code>GET /billers</code> (authenticated).</div></div><div class="panel-actions"><button type="button" class="btn btn-secondary btn-sm" id="inq-reload">' + icon('refresh') + 'Reload catalog</button></div></div>' +
      '    <div class="panel-body">' + catalogHtml + '</div>' +
      '  </section>' +
      '  <div class="grid grid-inquiry">' +
      '    <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>' + (selected ? 'Subscriber details — ' + esc(selected.name) : 'Subscriber details') + '</div><div class="panel-sub">' + (selected ? '<code>POST /quotes</code> for <strong>' + esc(selected.code) + '</strong> · ' + esc((svc && svc.name) || '') + '</div>' : 'Select a biller card to load its required input fields.</div>') + '</div>' +
      '      <div class="panel-body">' + (selected ? fieldsHtml : emptyBlock('No biller selected', 'The catalog on top lists every active biller returned by the API.', 'search')) + '</div>' +
      '    </section>' +
      '    <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">3</span>Quote result</div><div class="panel-sub">Amounts are exact EGP decimal strings returned by the API.</div></div></div>' +
      '      <div class="panel-body"><div class="stack">' + resultHtml + '</div></div>' +
      '    </section>' +
      '  </div>' +
      '</div>';

    // Bind
    document.getElementById('inq-reload').addEventListener('click', function () { VS.inquiry.billers = null; VS.inquiry.quote = null; VS.inquiry.error = null; loadInquiry(host); });
    Array.prototype.forEach.call(host.querySelectorAll('[data-biller]'), function (card) {
      card.addEventListener('click', function () {
        syncInquiryValues();
        var code = card.getAttribute('data-biller');
        if (VS.inquiry.selected !== code) { VS.inquiry.values = {}; VS.inquiry.serviceCode = ''; VS.inquiry.quote = null; VS.inquiry.error = null; }
        VS.inquiry.selected = code;
        renderInquiry(host);
      });
    });
    var svcSel = document.getElementById('inq-service');
    if (svcSel && svcSel.tagName === 'SELECT') {
      svcSel.addEventListener('change', function () { syncInquiryValues(); VS.inquiry.serviceCode = svcSel.value; VS.inquiry.quote = null; VS.inquiry.error = null; renderInquiry(host); });
    }
    var form = document.getElementById('inq-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        syncInquiryValues();
        var biller = VS.inquiry.billers.filter(function (b) { return b.code === VS.inquiry.selected; })[0];
        var service = currentService(biller, VS.inquiry.values.__serviceCode || VS.inquiry.serviceCode);
        var flds = (service && service.inputFields) || [];
        var subscriber = isCustomer ? accountMobile : '';
        if (!isCustomer) {
          for (var i = 0; i < flds.length; i++) { if (VS.inquiry.values[flds[i].name]) { subscriber = VS.inquiry.values[flds[i].name]; break; } }
        }
        if (!subscriber) {
          VS.inquiry.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: isCustomer ? 'Your signed-in account has no mobile number to use as the subscriber identifier.' : 'Enter the ' + ((flds[0] && (flds[0].label || flds[0].name)) || 'subscriber identifier') + ' before requesting a quote.' } };
          VS.inquiry.quote = null; renderInquiry(host); return;
        }
        var payload = { billerCode: biller.code, subscriberIdentifier: subscriber };
        if (service && service.code) payload.serviceCode = service.code;
        if (VS.inquiry.values.__requestedAmount) payload.requestedAmount = VS.inquiry.values.__requestedAmount;
        if (role() === 'AGENT' && VS.inquiry.values.__customerId) payload.customerId = VS.inquiry.values.__customerId;
        var btn = document.getElementById('inq-submit'); setLoading(btn, true);
        api('/quotes', { method: 'POST', body: payload }).then(function (res) {
          setLoading(btn, false);
          if (!res.ok) { VS.inquiry.error = res; VS.inquiry.quote = null; renderInquiry(host); return; }
          VS.inquiry.error = null; VS.inquiry.quote = res.data;
          renderInquiry(host);
        });
      });
      document.getElementById('inq-clear').addEventListener('click', function () {
        VS.inquiry.values = {}; VS.inquiry.quote = null; VS.inquiry.error = null; renderInquiry(host);
      });
    }
    var proceed = document.getElementById('inq-proceed');
    if (proceed) {
      proceed.addEventListener('click', function () {
        if (!VS.inquiry.quote) return;
        VS.pay.quote = VS.inquiry.quote; VS.pay.result = null; VS.pay.error = null; VS.pay.httpStatus = null;
        window.location.hash = '#/pay';
      });
    }
    var copyQ = document.getElementById('inq-copy-quote');
    if (copyQ) copyQ.addEventListener('click', function () { copyText(String(VS.inquiry.quote.quote.quoteId)); toast('Quote ID copied'); });
  }

  // ---------------------------------------------------------------------------
  // Pay Bill view
  // ---------------------------------------------------------------------------
  VS.pay.quoteIdDraft = '';

  function payResultCard(result, httpStatus, quote, keyUsed, quoteIdUsed) {
    var s = String(result.status || '').toUpperCase();
    var cardCls = s === 'COMPLETED' ? 'success' : s === 'REFUNDED' ? 'teal' : s === 'REJECTED' ? 'danger' : s === 'FUNDS_HELD' ? 'warn' : 'violet';
    var ico = s === 'COMPLETED' ? 'check' : s === 'REJECTED' ? 'alert' : s === 'REFUNDED' ? 'refresh' : 'clock';
    var statusLabel = { 200: '200 OK', 202: '202 Accepted', 422: '422 Unprocessable Entity' }[httpStatus] || ('HTTP ' + httpStatus);
    var a = result.amounts || {};
    var q = (quote && quote.quote) || {};
    var explain = {
      COMPLETED: 'Payment completed and the biller confirmed it. HTTP 200 is the final success response.',
      REFUNDED: 'Payment was sent to the biller but refused afterwards; funds were returned to your wallet (REFUNDED). HTTP 200 final state.',
      UNKNOWN: 'The biller has not confirmed yet. HTTP 202 means the payment is still in flight — it will be resolved asynchronously by biller callback or settlement reconciliation. Track it on the Timeline screen.',
      FUNDS_HELD: 'Funds are held while the bill waits for the biller\'s batch settlement (HTTP 202). It will move to Completed or Failed/Refunded when reconciliation runs.',
      REJECTED: 'The payment was rejected before or at the biller (HTTP 422). No funds were taken (or any hold was released). See reason below.',
    }[s] || '';
    return '<div class="result-card ' + cardCls + '">' +
      '<div class="result-head"><div class="result-title">' + icon(ico) + ' ' + statusBadge(s) + '<span class="badge badge-outline badge-sm">' + esc(statusLabel) + '</span>' + (result.cached ? '<span class="badge badge-warning badge-sm"><span class="dot"></span>idempotent replay · cached</span>' : '') + '</div></div>' +
      (result.reason ? '<div class="result-reason"><strong>Reason:</strong> ' + esc(result.reason) + '</div>' : '') +
      (result.message ? '<div class="result-reason"><strong>Message:</strong> ' + esc(result.message) + '</div>' : '') +
      '<div class="hint">' + esc(explain) + '</div>' +
      ((a && (a.principal || a.fee || a.total))
        ? '<div class="amount-list">' +
          (a.principal !== undefined ? '<div class="amount-row"><span class="amount-label">Principal</span><span class="amount-value">' + esc(a.principal) + ' EGP</span></div>' : '') +
          (a.fee !== undefined ? '<div class="amount-row"><span class="amount-label">Fee</span><span class="amount-value">' + esc(a.fee) + ' EGP</span></div>' : '') +
          (a.commission !== undefined ? '<div class="amount-row"><span class="amount-label">Agent commission</span><span class="amount-value">' + esc(a.commission) + ' EGP</span></div>' : '') +
          (a.total !== undefined ? '<div class="amount-row total"><span class="amount-label">Total</span><span class="amount-value">' + esc(a.total) + ' EGP</span></div>' : '') +
          '</div>'
        : '') +
      '<div class="meta-grid">' +
        kv('Payment reference', result.paymentRef || '—', true) +
        kv('Quote ID', quoteIdUsed || q.quoteId || '—', true) +
        kv('Idempotency-Key sent', keyUsed || '—', true) +
        (quote && quote.biller ? kv('Biller', quote.biller.code + ' · ' + quote.biller.name) : '') +
        (q.subscriberIdentifier ? kv('Subscriber', q.subscriberIdentifier, true) : '') +
      '</div>' +
      '</div>';
  }

  function payWithKey(host, key, quoteId) {
    VS.pay.error = null; VS.pay.result = null; VS.pay.httpStatus = null;
    if (!quoteId) {
      VS.pay.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'A quoteId is required. Go to Bill Inquiry to create a quote first.' } };
      renderPay(host); return;
    }
    if (!key) {
      VS.pay.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'Idempotency-Key is required by POST /payments. Click "New key" to generate one.' } };
      renderPay(host); return;
    }
    VS.pay.loading = true;
    VS.pay.key = key;
    VS.pay.lastQuoteId = String(quoteId);
    skipFormSync = 'pay';
    renderPay(host);
    api('/payments', { method: 'POST', body: { quoteId: String(quoteId) }, idempotencyKey: key }).then(function (res) {
      VS.pay.loading = false;
      skipFormSync = 'pay';
      var d = res.data;
      var isPaymentResult = d && typeof d === 'object' && typeof d.status === 'string' && [200, 202, 422].indexOf(res.status) !== -1;
      if (isPaymentResult) {
        VS.pay.result = d; VS.pay.httpStatus = res.status; VS.pay.error = null;
        var q = VS.pay.quote || {};
        setLastPayment({
          result: d, httpStatus: res.status, quoteId: String(quoteId),
          billerCode: (q.biller && q.biller.code) || (q.quote && q.quote.billerCode) || null,
          billerName: (q.biller && q.biller.name) || null,
          subscriberIdentifier: (q.quote && q.quote.subscriberIdentifier) || null,
          amounts: d.amounts || null, key: key, at: new Date().toISOString(),
        });
        if (d.paymentRef) {
          rememberPayment({
            paymentRef: d.paymentRef, status: d.status, quoteId: String(quoteId), key: key,
            billerCode: (q.biller && q.biller.code) || (q.quote && q.quote.billerCode) || null,
            billerName: (q.biller && q.biller.name) || null,
            subscriberIdentifier: (q.quote && q.quote.subscriberIdentifier) || null,
            total: (d.amounts && d.amounts.total) || (q.quote && q.quote.totalAmount) || null,
            httpStatus: res.status, at: new Date().toISOString(),
          });
        }
        // After a successful/rejected attempt, a fresh key is pre-generated for a *new* payment,
        // but the previous key is kept for the "Retry same key" button.
        VS.pay.lastKey = key;
        VS.pay.key = uuid();
        VS.pay.quoteIdDraft = String(quoteId);
      } else {
        VS.pay.error = res; VS.pay.lastKey = key;
      }
      renderPay(host);
      // A payment moves money (hold / capture / release): refresh the cached wallet so
      // Wallet & Ledger shows the new amounts as soon as it is opened.
      if (isPaymentResult) refreshWalletInBackground();
    });
  }

  function renderPay(host) {
    if (!canPayBills()) {
      host.innerHTML = '<div class="view">' + lockedRoleHtml('Pay Bill',
        '<code>POST /payments</code> is restricted to <strong>CUSTOMER</strong> and <strong>AGENT</strong> accounts. Use the Support &amp; Admin tools to look up payments and manage settlement files for your role.</div>') + '</div>';
      return;
    }
    if (skipFormSync === 'pay') {
      skipFormSync = null;
    } else if (document.getElementById('pay-key')) {
      VS.pay.key = trimmed('pay-key');
      VS.pay.quoteIdDraft = trimmed('pay-quote-id');
      if (document.getElementById('pay-quote-id') && document.getElementById('pay-quote-id').readOnly) VS.pay.quoteIdDraft = VS.pay.quoteIdDraft || '';
    }
    var st = VS.pay;
    var q = st.quote;
    var quoteId = (q && q.quote && q.quote.quoteId) || st.quoteIdDraft || '';
    var resultHtml = '';
    if (st.loading) resultHtml += '<div class="result-card info"><div class="loading-block"><span class="spinner"></span>Sending <code>POST /payments</code> with Idempotency-Key <span class="mono">' + esc(st.key) + '</span>…</div></div>';
    if (st.error) resultHtml += errorBanner(st.error, 'Payment request failed');
    if (st.result) resultHtml += payResultCard(st.result, st.httpStatus, st.quote, st.lastKey || st.key, quoteId);
    if (!resultHtml) {
      resultHtml = '<div class="locked-note">' + icon('info') + '<div><strong>No payment executed yet</strong>Each click of <em>Pay bill</em> sends one <code>POST /payments</code> request with the Idempotency-Key shown on the left. The raw HTTP status and body decide how the outcome is displayed.</div></div>';
    }
    resultHtml += '<details class="disclosure"><summary>How the UI interprets POST /payments responses</summary><div class="disclosure-body"><div class="stack-sm small">' +
      '<div><span class="badge badge-success badge-sm">200</span> Final status returned in body — <code>COMPLETED</code> or <code>REFUNDED</code>; replays of a stored key return the cached body with <code>cached: true</code>.</div>' +
      '<div><span class="badge badge-violet badge-sm">202</span> <code>UNKNOWN</code> or <code>FUNDS_HELD</code> — accepted, resolution is asynchronous (callback / requery / settlement).</div>' +
      '<div><span class="badge badge-rose badge-sm">422</span> <code>REJECTED</code> — body has <code>status: "REJECTED"</code> and a <code>reason</code> (e.g. insufficient funds, limits, biller refused).</div>' +
      '<div><span class="badge badge-danger badge-sm">409</span> Conflict error envelope — e.g. same bill already in progress, idempotency key reused with a different request, or an expired quote.</div>' +
      '<div><span class="badge badge-danger badge-sm">400</span> Missing <code>Idempotency-Key</code> or validation error envelope with <code>details</code>.</div>' +
      '</div></div></details>';

    var recent = recentPayments.length
      ? '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>Reference</th><th>Status</th><th>Biller</th><th class="num">Total</th><th>When</th><th class="actions-cell">Actions</th></tr></thead><tbody>' +
        recentPayments.map(function (p) {
          return '<tr><td class="mono">' + esc(p.paymentRef) + '</td><td>' + statusBadge(p.status, true) + '</td><td class="small">' + esc(p.billerCode || '—') + '</td><td class="num">' + esc(p.total || '—') + '</td><td class="small nowrap">' + esc(fmtDateTime(p.at)) + '</td>' +
            '<td class="actions-cell"><button type="button" class="btn btn-secondary btn-sm" data-open-timeline="' + attr(p.paymentRef) + '">Timeline →</button></td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="hint">Saved in this browser from your own <code>POST /payments</code> responses. Customer accounts have no payment-list endpoint; SUPPORT can look up any reference in the Support &amp; Admin panel.</div>'
      : emptyBlock('No payments yet', 'Payment results (with a paymentRef) are remembered here in this browser.', 'receipt');

    var quotePanel;
    if (q && q.quote) {
      quotePanel = quoteCardHtml(q, {
        actions: '<div class="form-actions"><button type="button" class="btn btn-secondary btn-sm" id="pay-change-quote">← Choose another quote</button></div>',
      });
    } else {
      quotePanel = '<div class="stack">' +
        '<div class="locked-note">' + icon('info') + '<div><strong>No quote attached</strong>Create a quote on the Bill Inquiry screen and choose <em>Proceed to Pay</em>, or paste an existing numeric <code>quoteId</code> below (quotes expire server-side).</div></div>' +
        fieldHtml('pay-quote-id', 'Existing quote ID', { value: st.quoteIdDraft || '', mono: true, placeholder: 'e.g. 7', hint: 'Numeric id returned as <code>quote.quoteId</code> from <code>POST /quotes</code>.' }) +
        '<div class="form-actions"><button type="button" class="btn btn-secondary btn-sm" id="pay-go-inquiry">' + icon('search') + 'Go to Bill Inquiry</button></div>' +
        '</div>';
    }

    var canRetry = !!(st.lastKey && st.lastQuoteId && (st.result || st.error));
    var retryQuoteId = st.lastQuoteId || st.quoteIdDraft || quoteId;

    host.innerHTML =
      '<div class="view">' +
      '  <div class="grid grid-pay">' +
      '    <div class="stack">' +
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Quote to pay</div><div class="panel-sub">The payment executes a quote created by <code>POST /quotes</code>. Only the <code>quoteId</code> is sent to the API.</div></div></div>' +
      '        <div class="panel-body">' + quotePanel + '</div>' +
      '      </section>' +
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>Execute payment</div><div class="panel-sub"><code>POST /payments</code> · header <code>Idempotency-Key</code> · body <code>{ quoteId }</code></div></div><div class="panel-actions"><span class="badge badge-outline badge-sm">Role: ' + esc(role()) + '</span></div></div>' +
      '        <div class="panel-body">' +
      '          <div class="form-grid">' +
                 fieldHtml('pay-quote-id-ro', 'Quote ID', { value: quoteId || '', mono: true, disabled: true, hint: quoteId ? 'Taken from the quote panel on the left.' : 'No quote selected — use the quote ID field on the left or create one in Bill Inquiry.' }) +
                 fieldHtml('pay-key', 'Idempotency-Key', { value: st.key, mono: true, required: true, hint: 'Auto-generated UUID and fully editable. Reuse the exact same key to retry the same payment; the API returns the stored response (<code>cached: true</code>) or <code>409</code> if the request differs.' }) +
      '          </div>' +
      '          <div class="form-actions">' +
      '            <button type="button" class="btn btn-primary btn-lg" id="pay-submit"' + (st.loading ? ' disabled' : '') + '>' + icon('send') + 'Pay bill' + (quoteId ? ' (quote #' + esc(quoteId) + ')' : '') + '</button>' +
      '            <button type="button" class="btn btn-secondary btn-sm" id="pay-newkey">' + icon('refresh') + 'New key</button>' +
      (canRetry ? '            <button type="button" class="btn btn-secondary btn-sm" id="pay-retry-same">' + icon('refresh') + 'Retry with exact same key</button>' : '') +
      '            <button type="button" class="btn btn-ghost btn-sm" id="pay-copy-key">' + icon('copy') + 'Copy key</button>' +
      '          </div>' +
      (st.lastKey && st.lastKey !== st.key ? '<div class="hint">Last key sent: <code class="mono">' + esc(st.lastKey) + '</code> — “Retry with exact same key” re-sends it with quote #' + esc(retryQuoteId || '—') + '. The field above currently holds a fresh key for a new payment.</div>' : '') +
      '          <div class="hint">No header → <code>400 Idempotency-Key header is required</code>. Request validation errors are shown with their <code>details</code> list.</div>' +
      '        </div>' +
      '      </section>' +
      '    </div>' +
      '    <div class="stack">' +
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">3</span>Payment outcome</div><div class="panel-sub">Shown exactly as returned by the API, together with the HTTP status code.</div></div></div>' +
      '        <div class="panel-body"><div class="stack">' + resultHtml + '</div></div>' +
      (st.result && (st.result.status === 'UNKNOWN' || st.result.status === 'FUNDS_HELD' || st.result.status === 'REFUNDED')
        ? '        <div class="panel-foot"><div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" id="pay-open-timeline">' + icon('clock') + 'Track ' + esc(st.result.paymentRef || '') + ' on the Timeline →</button>' +
          ((st.result.status === 'UNKNOWN' || st.result.status === 'FUNDS_HELD') && st.result.paymentRef
            ? '<a class="btn btn-primary btn-sm" id="pay-open-biller" href="./company.html?ref=' + attr(encodeURIComponent(st.result.paymentRef)) + '">' + icon('building') + 'Company Portal: accept / decline this bill →</a>' : '') +
          '</div></div>'
        : '') +
      '      </section>' +
      '      <section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('receipt') + 'Recent payments (this browser)</div><div class="panel-sub">Kept in localStorage for convenience. Open one in the Timeline to see the authoritative record.</div></div></div>' +
      '        <div class="panel-body">' + recent + '</div>' +
      '      </section>' +
      '    </div>' +
      '  </div>' +
      '</div>';

    // Bind
    document.getElementById('pay-newkey').addEventListener('click', function () {
      VS.pay.key = uuid(); VS.pay.quoteIdDraft = trimmed('pay-quote-id') || VS.pay.quoteIdDraft;
      skipFormSync = 'pay'; renderPay(host);
      var k = document.getElementById('pay-key'); if (k) { k.focus(); k.select(); }
    });
    document.getElementById('pay-copy-key').addEventListener('click', function () { copyText(VS.pay.key); toast('Idempotency-Key copied'); });
    document.getElementById('pay-submit').addEventListener('click', function () {
      var key = trimmed('pay-key');
      var qid = (VS.pay.quote && VS.pay.quote.quote && VS.pay.quote.quote.quoteId) || trimmed('pay-quote-id') || VS.pay.quoteIdDraft;
      payWithKey(host, key, qid);
    });
    var retry = document.getElementById('pay-retry-same');
    if (retry) retry.addEventListener('click', function () {
      VS.pay.key = VS.pay.lastKey;
      payWithKey(host, VS.pay.lastKey, VS.pay.lastQuoteId);
    });
    var change = document.getElementById('pay-change-quote');
    if (change) change.addEventListener('click', function () { VS.pay.quote = null; VS.pay.result = null; VS.pay.error = null; window.location.hash = '#/inquiry'; });
    var go = document.getElementById('pay-go-inquiry');
    if (go) go.addEventListener('click', function () { window.location.hash = '#/inquiry'; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-open-timeline]'), function (b) {
      b.addEventListener('click', function () {
        VS.timeline.ref = b.getAttribute('data-open-timeline'); VS.timeline.result = null; VS.timeline.error = null;
        window.location.hash = '#/timeline';
      });
    });
    var ot = document.getElementById('pay-open-timeline');
    if (ot) ot.addEventListener('click', function () {
      if (VS.pay.result && VS.pay.result.paymentRef) { VS.timeline.ref = VS.pay.result.paymentRef; VS.timeline.result = null; VS.timeline.error = null; }
      window.location.hash = '#/timeline';
    });
  }

  // ---------------------------------------------------------------------------
  // Payment Status & Timeline view
  // ---------------------------------------------------------------------------
  function up(v) { return String(v === null || v === undefined ? '' : v).toUpperCase(); }

  function loadTimelineLookup(host, silent) {
    var st = VS.timeline;
    if (activeView !== 'timeline') return;
    var ref = String(st.ref || '').trim();
    if (!ref) { st.error = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'Enter a payment reference (paymentRef or biller reference).' } }; renderTimeline(host); return; }
    st.loading = true; if (!silent) { st.error = null; st.result = null; renderTimeline(host); }
    api('/support/payments/' + encodeURIComponent(ref)).then(function (res) {
      st.loading = false;
      if (!res.ok) { if (!silent) { st.error = res; st.result = null; } renderTimeline(host); return; }
      st.error = null; st.result = res.data; st.fromLocal = false;
      renderTimeline(host);
    });
  }

  function stopAutoRefresh() {
    if (VS.timeline.autoTimer) { clearInterval(VS.timeline.autoTimer); VS.timeline.autoTimer = null; }
  }

  function renderTimeline(host) {
    var st = VS.timeline;
    var isSupport = hasRole('SUPPORT');
    if (document.getElementById('tl-ref')) st.ref = trimmed('tl-ref');
    stopAutoRefresh();
    if (!isSupport) {
      st.auto = false;
      renderTimelineLocal(host);
      return;
    }
    var r = st.result;
    var p = r && r.payment ? r.payment : null;
    var state = p ? up(p.state || p.payment_state) : '';
    var needsPoll = state === 'UNKNOWN' || state === 'FUNDS_HELD';
    var transitions = (r && r.transitions) || [];
    var reached = transitions.map(function (t) { return up(t.to_state); }).concat(state ? [state] : []);

    var body = '';
    if (st.loading && !r) body = loadingBlock('Looking up payment…');
    if (st.error) body += errorBanner(st.error, 'Payment lookup failed');
    if (p) {
      var a = function (v) { return v === null || v === undefined || v === '' ? '—' : esc(v); };
      body +=
        '<div class="result-card ' + (state === 'COMPLETED' ? 'success' : state === 'FAILED' || state === 'REJECTED' ? 'danger' : state === 'UNKNOWN' ? 'violet' : state === 'REFUNDED' ? 'teal' : state === 'FUNDS_HELD' ? 'warn' : 'info') + '">' +
        '  <div class="result-head"><div class="result-title">' + statusBadge(state) + '<span class="mono">' + esc(p.payment_ref || p.paymentRef || '—') + '</span>' + (p.biller_code ? '<span class="badge badge-outline badge-sm">' + esc(p.biller_code) + ' · ' + esc(p.biller_name || '') + '</span>' : '') + '</div>' +
        '    <button type="button" class="btn btn-secondary btn-sm" id="tl-refresh"' + (st.loading ? ' disabled' : '') + '>' + icon('refresh') + (st.loading ? 'Refreshing…' : 'Refresh status') + '</button></div>' +
        (p.failure_reason ? '  <div class="result-reason"><strong>Failure reason:</strong> ' + esc(p.failure_reason) + '</div>' : '') +
        '  <div class="lifecycle">' + lifecycleHtml(reached, state) + '</div>' +
        '  <div class="amount-list">' +
        '    <div class="amount-row"><span class="amount-label">Principal</span><span class="amount-value">' + a(p.principal_amount) + ' ' + esc(p.currency || 'EGP') + '</span></div>' +
        '    <div class="amount-row"><span class="amount-label">Service fee</span><span class="amount-value">' + a(p.service_fee) + ' ' + esc(p.currency || 'EGP') + '</span></div>' +
        '    <div class="amount-row"><span class="amount-label">Agent commission</span><span class="amount-value">' + a(p.commission_amount) + ' ' + esc(p.currency || 'EGP') + '</span></div>' +
        '    <div class="amount-row total"><span class="amount-label">Total</span><span class="amount-value">' + a(p.total_amount) + ' ' + esc(p.currency || 'EGP') + '</span></div>' +
        '  </div>' +
        '  <div class="meta-grid">' +
             kv('Payment ID', p.id, true) + kv('Quote ID', p.quote_id, true) + kv('Subscriber', p.subscriber_identifier, true) + kv('Biller reference', p.biller_reference || '—', true) +
             kv('Customer', (p.customer_name || '—') + (p.customer_mobile ? ' · ' + p.customer_mobile : '') + (p.customer_id ? ' (#' + p.customer_id + ')' : '')) +
             kv('Agent', p.agent_id ? ((p.agent_name || '—') + (p.agent_mobile ? ' · ' + p.agent_mobile : '') + ' (#' + p.agent_id + ')') : '—') +
             kv('Payer wallet', p.payer_wallet_id, true) + kv('Cairo business date', p.cairo_business_date) +
             kv('Created at', fmtDateTime(p.created_at)) + kv('Finalized at', fmtDateTime(p.finalized_at)) +
        '  </div>' +
        '</div>';

      if (needsPoll) {
        body += '<div class="banner banner-warning"><span class="banner-icon">' + icon('clock') + '</span><div class="banner-body"><div class="banner-title">Asynchronous outcome in progress</div><div class="banner-message">State is ' + esc(state) + '. It changes when the biller callback, requery worker or a settlement import resolves it. Use Refresh status or enable auto-refresh (polls every 4s while this screen stays open).</div>' +
          '<div class="row-wrap" style="margin-top:6px"><label class="checkline"><input type="checkbox" id="tl-auto" ' + (st.auto ? 'checked' : '') + ' /> Auto-refresh while UNKNOWN / FUNDS_HELD</label></div></div></div>';
      }

      // Transitions
      body += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('clock') + 'State transitions (' + transitions.length + ')</div><div class="panel-sub">From <code>payment_transitions</code>, ordered by <code>occurred_at</code>.</div></div></div><div class="panel-body">' +
        (transitions.length
          ? '<ul class="timeline">' + transitions.map(function (t) {
              var from = up(t.from_state), to = up(t.to_state);
              return '<li class="timeline-item"><span class="timeline-dot"></span><div class="timeline-body">' +
                '<div class="timeline-title">' + (from ? statusBadge(from, true) + '<span class="lifecycle-arrow">→</span>' : '') + statusBadge(to, true) + '</div>' +
                '<div class="timeline-meta"><span>source: <strong>' + esc(t.trigger_source || '—') + '</strong></span>' + (t.actor_id ? '<span>actor #' + esc(t.actor_id) + '</span>' : '') + '<span>' + esc(fmtDateTime(t.occurred_at)) + '</span></div>' +
                '</div></li>';
            }).join('') + '</ul>'
          : emptyBlock('No transitions recorded', 'The lookup returned an empty transitions array.', 'clock')) +
        '</div></section>';

      // Ledger entries
      var le = r.ledgerEntries || [];
      body += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('wallet') + 'Ledger entries (' + le.length + ')</div><div class="panel-sub">Wallet postings whose reference matches this payment.</div></div></div><div class="panel-body">' +
        (le.length
          ? '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>Wallet</th><th>Type</th><th>Bucket</th><th class="num">Amount</th><th>Direction</th><th>When</th></tr></thead><tbody>' +
            le.map(function (e) {
              return '<tr><td class="mono">#' + esc(e.walletId) + '</td><td><span class="badge badge-neutral badge-sm">' + esc(e.type) + '</span></td><td class="small">' + esc(e.bucket) + '</td><td class="num" style="font-weight:700;color:' + (e.direction === 'CREDIT' ? '#15803d' : '#b91c1c') + '">' + esc(signedAmount(e.amount, e.direction)) + ' ' + esc(e.currency || 'EGP') + '</td><td class="small">' + esc(e.direction) + '</td><td class="small nowrap">' + esc(fmtDateTime(e.createdAt)) + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : emptyBlock('No ledger entries', 'Nothing was posted to a wallet for this reference.', 'list')) +
        '</div></section>';

      // Callbacks
      var cbs = r.callbacks || [];
      body += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('bolt') + 'Biller callbacks (' + cbs.length + ')</div><div class="panel-sub">Raw callbacks received for this payment, including signature verification outcome.</div></div></div><div class="panel-body">' +
        (cbs.length
          ? '<div class="stack-sm">' + cbs.map(function (c) {
              var raw = c.raw_payload === undefined ? '' : (typeof c.raw_payload === 'string' ? c.raw_payload : pretty(c.raw_payload));
              return '<div class="attempt-row"><span class="idx">#' + esc(c.id) + '</span>' +
                '<span class="badge badge-outline badge-sm">' + esc(c.biller_code || '—') + '</span>' +
                '<span class="badge badge-sm ' + (up(c.callback_status) === 'PROCESSED' || up(c.callback_status) === 'ACCEPTED' || up(c.callback_status) === 'APPLIED' ? 'badge-success' : up(c.callback_status) === 'REJECTED' || up(c.callback_status) === 'FAILED' ? 'badge-danger' : 'badge-neutral') + '">' + esc(c.callback_status || '—') + '</span>' +
                '<span class="badge badge-sm ' + (c.signature_valid ? 'badge-success' : 'badge-danger') + '">signature ' + (c.signature_valid ? 'valid' : 'invalid') + '</span>' +
                '<span class="muted">' + esc(fmtDateTime(c.received_at)) + '</span></div>' +
                (raw ? '<details class="disclosure"><summary>raw_payload</summary><div class="disclosure-body"><pre class="code-block">' + esc(raw) + '</pre></div></details>' : '');
            }).join('') + '</div>'
          : emptyBlock('No callbacks received', 'The biller has not sent (or this payment does not use) an asynchronous callback.', 'bolt')) +
        '</div></section>';

      // Requery attempts
      var rq = r.requeryAttempts || [];
      body += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('refresh') + 'Requery attempts (' + rq.length + ')</div><div class="panel-sub">Scheduled status checks against the biller for UNKNOWN payments.</div></div></div><div class="panel-body">' +
        (rq.length
          ? '<div class="attempts-list">' + rq.map(function (x) {
              return '<div class="attempt-row"><span class="idx">#' + esc(x.attempt_number) + '</span><span class="badge badge-outline badge-sm">' + esc(x.status || '—') + '</span>' +
                '<span>scheduled ' + esc(fmtDateTime(x.scheduled_at)) + '</span><span class="muted">executed ' + esc(x.executed_at ? fmtDateTime(x.executed_at) : '—') + '</span>' +
                (x.result_outcome ? '<span class="badge badge-neutral badge-sm">outcome: ' + esc(x.result_outcome) + '</span>' : '') +
                (x.last_error ? '<span class="badge badge-danger badge-sm break">error: ' + esc(short(x.last_error, 90)) + '</span>' : '') + '</div>';
            }).join('') + '</div>'
          : emptyBlock('No requery attempts', 'Requery attempts are scheduled only when a payment is UNKNOWN.', 'refresh')) +
        '</div></section>';

      // Notifications & settlement references
      var notes = r.notifications || [];
      var settle = r.settlementReferences || [];
      body += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('file') + 'Notifications (' + notes.length + ') &amp; settlement references (' + settle.length + ')</div><div class="panel-sub">Customer notifications and reconciliation discrepancy rows linked to this payment.</div></div></div><div class="panel-body"><div class="grid grid-2">' +
        '<div>' + (notes.length
          ? '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>ID</th><th>Type / event</th><th>Status</th><th>When</th></tr></thead><tbody>' + notes.map(function (n) {
              return '<tr><td class="mono">' + esc(n.id) + '</td><td class="small">' + esc(n.type || n.notification_type || n.event || n.channel || '—') + '</td><td class="small">' + esc(n.status || n.delivery_status || n.state || '—') + '</td><td class="small nowrap">' + esc(fmtDateTime(n.created_at)) + '</td></tr>';
            }).join('') + '</tbody></table></div>' + '<details class="disclosure" style="margin-top:8px"><summary>Raw notification rows</summary><div class="disclosure-body"><pre class="code-block">' + esc(pretty(notes)) + '</pre></div></details>'
          : emptyBlock('No notifications', 'No customer notifications recorded for this payment.', 'info')) + '</div>' +
        '<div>' + (settle.length
          ? '<div class="stack-sm">' + settle.map(function (s) {
              return '<div class="attempt-row"><span class="idx">#' + esc(s.id) + '</span><span class="badge badge-outline badge-sm">' + esc(s.reason || s.discrepancy_type || 'discrepancy') + '</span><span class="muted">' + esc(s.business_date || '') + '</span><span class="badge badge-sm badge-neutral">' + esc(s.settlement_status || s.resolution_status || s.status || '—') + '</span></div>';
            }).join('') + '</div><details class="disclosure" style="margin-top:8px"><summary>Raw settlement rows</summary><div class="disclosure-body"><pre class="code-block">' + esc(pretty(settle)) + '</pre></div></details>'
          : emptyBlock('No settlement references', 'This payment has not appeared in an imported settlement file.', 'file')) + '</div>' +
        '</div></div></section>';
    }

    host.innerHTML =
      '<div class="view">' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Look up a payment</div><div class="panel-sub"><code>GET /support/payments/:reference</code> — SUPPORT role. Accepts a PayLink <strong>paymentRef</strong> or a <strong>biller reference</strong> (ambiguous biller references return <code>409</code>).</div></div><div class="panel-actions">' + roleBadge(role()) + '</div></div>' +
      '    <div class="panel-body">' +
      '      <div class="form">' +
      '        <div class="field"><label for="tl-ref">Payment reference <span class="required">*</span></label>' +
      '          <div class="input-row"><input id="tl-ref" class="mono" value="' + attr(st.ref || '') + '" placeholder="e.g. PAY-2026-0001 (paymentRef or billerReference)" spellcheck="false" autocomplete="off" />' +
      '          <button type="button" class="btn btn-primary" id="tl-lookup">' + icon('search') + 'Look up</button></div>' +
      '          <div class="hint">Customer accounts have no self-service payment lookup endpoint in the API; the authoritative record comes from this SUPPORT-only lookup. The last <code>POST /payments</code> response you made is also available below.</div>' +
      '        </div>' +
      (recentPayments.length ? '        <div class="row-wrap"><span class="small muted">Recent from this browser:</span>' + recentPayments.slice(0, 6).map(function (x) { return '<button type="button" class="btn btn-ghost btn-sm mono" data-tl-pick="' + attr(x.paymentRef) + '">' + esc(short(x.paymentRef, 22)) + '</button>'; }).join('') + '</div>' : '') +
      '      </div>' +
      '    </div>' +
      '    <div class="panel-foot">Unknown outcomes are resolved asynchronously by TopUpNet callbacks, requery scheduling, or settlement reconciliation imports (ADMIN / FINANCE_ANALYST).</div>' +
      '  </section>' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>Payment record, lifecycle &amp; timeline</div><div class="panel-sub">' + (p ? 'Showing reference <span class="mono">' + esc(p.payment_ref || st.ref) + '</span>' : 'Look up a reference to load the authoritative payment record.') + '</div></div></div>' +
      '    <div class="panel-body"><div class="stack">' + (body || emptyBlock('No payment loaded', 'Enter a payment reference above (SUPPORT role required for server lookup).', 'clock')) + '</div></div>' +
      '  </section>' +
      '</div>';

    document.getElementById('tl-lookup').addEventListener('click', function () { loadTimelineLookup(host, false); });
    var refEl = document.getElementById('tl-ref');
    refEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); loadTimelineLookup(host, false); } });
    Array.prototype.forEach.call(host.querySelectorAll('[data-tl-pick]'), function (b) {
      b.addEventListener('click', function () { VS.timeline.ref = b.getAttribute('data-tl-pick'); VS.timeline.result = null; loadTimelineLookup(host, false); });
    });
    var rf = document.getElementById('tl-refresh');
    if (rf) rf.addEventListener('click', function () { loadTimelineLookup(host, true); });
    var auto = document.getElementById('tl-auto');
    if (auto) auto.addEventListener('change', function () {
      VS.timeline.auto = auto.checked;
      stopAutoRefresh();
      if (VS.timeline.auto) {
        VS.timeline.autoTimer = setInterval(function () {
          if (activeView !== 'timeline' || !VS.timeline.result) { stopAutoRefresh(); return; }
          loadTimelineLookup(host, true);
        }, 4000);
        toast('Auto-refresh on — polling every 4s');
      }
    });
    if (st.auto && needsPoll) {
      st.autoTimer = setInterval(function () {
        if (activeView !== 'timeline' || !VS.timeline.result) { stopAutoRefresh(); return; }
        loadTimelineLookup(host, true);
      }, 4000);
    }
  }

  function renderTimelineLocal(host) {
    var st = VS.timeline;
    var lp = lastPayment;
    var lastHtml;
    if (lp && lp.result) {
      var quoteLike = { quote: { quoteId: lp.quoteId, billerCode: lp.billerCode, subscriberIdentifier: lp.subscriberIdentifier }, biller: lp.billerCode ? { code: lp.billerCode, name: lp.billerName || lp.billerCode } : null };
      lastHtml =
        payResultCard(lp.result, lp.httpStatus, quoteLike, lp.key, lp.quoteId) +
        '<div class="row-wrap">' +
        (lp.result.paymentRef ? '<button type="button" class="btn btn-secondary btn-sm" id="tl-local-copy">' + icon('copy') + 'Copy paymentRef</button>' : '') +
        '<button type="button" class="btn btn-secondary btn-sm" id="tl-local-replay">' + icon('refresh') + 'Replay this request (same Idempotency-Key)</button>' +
        '</div>' +
        '<div id="tl-local-msg"></div>' +
        '<div class="hint">Replaying sends <code>POST /payments</code> with the same key and quote <code>#' + esc(lp.quoteId || '—') + '</code>. If the original request was stored, the API returns the cached response body (<code>cached: true</code>) without charging again.</div>';
    } else {
      lastHtml = emptyBlock('No local payment result', 'Pay a bill on the Pay screen and its POST /payments response will appear here.', 'receipt');
    }

    host.innerHTML =
      '<div class="view">' +
      '  <div class="banner banner-info"><span class="banner-icon">' + icon('lock') + '</span><div class="banner-body"><div class="banner-title">Server-side lookup is restricted to SUPPORT</div>' +
      '    <div class="banner-message"><code>GET /support/payments/:reference</code> is a SUPPORT-only endpoint in the PayLink API, and there is no customer-facing payment GET/list endpoint. Signed in as ' + esc(role()) + ', this screen therefore shows only the last <code>POST /payments</code> response stored in this browser — nothing is fabricated.</div>' +
      '    <div class="banner-meta"><span class="badge badge-outline badge-sm">To inspect a full timeline: log in with a SUPPORT account</span></div></div></div>' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('clock') + 'Last payment from this browser</div><div class="panel-sub">Stored locally from your most recent <code>POST /payments</code> call.</div></div></div>' +
      '    <div class="panel-body"><div class="stack">' + lastHtml + '</div></div>' +
      '  </section>' +
      '  <section class="panel"><div class="panel-head"><div><div class="panel-title">Payment lifecycle reference</div><div class="panel-sub">All 8 states the backend can report.</div></div></div><div class="panel-body"><div class="stack-sm">' + allStatesLegend() +
      '    <div class="hint">Happy path: Initiated → Funds Held → Sent to Biller → Completed. Failure: … → Failed → Refunded. Async: … → Unknown → Completed, or Failed/Rejected → Refunded.</div></div></div></section>' +
      '</div>';

    var cp = document.getElementById('tl-local-copy');
    if (cp) cp.addEventListener('click', function () { copyText(lastPayment.result.paymentRef); toast('paymentRef copied'); });
    var rp = document.getElementById('tl-local-replay');
    if (rp) rp.addEventListener('click', function () {
      if (!lastPayment || !lastPayment.key || !lastPayment.quoteId) return;
      setLoading(rp, true);
      api('/payments', { method: 'POST', body: { quoteId: String(lastPayment.quoteId) }, idempotencyKey: lastPayment.key }).then(function (res) {
        setLoading(rp, false);
        var msg = document.getElementById('tl-local-msg');
        if (!msg) return;
        if (res.ok && res.data && res.data.status) {
          setLastPayment(Object.assign({}, lastPayment, { result: res.data, httpStatus: res.status, at: new Date().toISOString() }));
          refreshWalletInBackground(); // a replayed payment can still move money (hold / capture / release)
          msg.innerHTML = bannerHtml('success', 'Replay response received (HTTP ' + res.status + ')', 'Status ' + res.data.status + (res.data.cached ? ' · cached: true (stored response returned)' : ''));
          renderTimeline(host);
        } else {
          msg.innerHTML = errorBanner(res, 'Replay failed');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Support & Admin view
  // ---------------------------------------------------------------------------
  var CSV_EXAMPLE = 'payment_ref,status,amount,biller_reference\nPAY-2026-0001,PAID,51.00,TOP-01000000000\nPAY-2026-0002,FAILED,50.00,';
  function supportTabs() {
    var tabs = [];
    if (hasRole('SUPPORT')) { tabs.push({ id: 'lookup', label: 'Payment lookup' }); tabs.push({ id: 'accounts', label: 'Block / unblock account' }); }
    if (hasRole('ADMIN', 'FINANCE_ANALYST')) tabs.push({ id: 'settlement', label: 'Settlement import' });
    if (hasRole('ADMIN', 'FINANCE_ANALYST')) tabs.push({ id: 'batch', label: 'Batch payments' });
    if (hasRole('ADMIN', 'AUDITOR')) tabs.push({ id: 'audit', label: 'Audit logs' });
    if (hasRole('ADMIN')) {
      tabs.push({ id: 'catalog', label: 'Biller catalog' });
      tabs.push({ id: 'config', label: 'Runtime config' });
      tabs.push({ id: 'verification', label: 'Verification requests' });
      tabs.push({ id: 'staff', label: 'Staff accounts' });
      tabs.push({ id: 'reports', label: 'Daily totals' });
    }
    return tabs;
  }
  function syncSettlementForm() {
    if (document.getElementById('st-raw') || document.getElementById('st-biller')) {
      var sp = VS.support;
      if (document.getElementById('st-biller')) sp.billerCode = val('st-biller');
      if (document.getElementById('st-bizdate')) sp.businessDate = trimmed('st-bizdate');
      if (document.getElementById('st-raw')) sp.raw = val('st-raw');
    }
  }

  function renderSupport(host) {
    var tabs = supportTabs();
    var st = VS.support;
    if (!tabs.length) {
      host.innerHTML = '<div class="locked-note">' + icon('lock') + '<div><strong>No tools for your role</strong>Support &amp; Admin tools require SUPPORT, ADMIN, FINANCE_ANALYST or AUDITOR. Your role is ' + roleBadge(role(), true) + '.</div></div>';
      return;
    }
    if (!tabs.some(function (t) { return t.id === st.tab; })) st.tab = tabs[0].id;
    var acct = session.account;

    var body = '';
    if (st.tab === 'lookup') body = supportLookupHtml(st);
    else if (st.tab === 'accounts') body = supportAccountsHtml(st);
    else if (st.tab === 'settlement') body = supportSettlementHtml(st);
    else if (st.tab === 'audit') body = supportAuditHtml(st);
    else if (st.tab === 'catalog') body = supportCatalogHtml(st);
    else if (st.tab === 'config') body = supportConfigHtml(st);
    else if (st.tab === 'batch') body = supportBatchHtml(st);
    else if (st.tab === 'verification') body = supportVerificationHtml(st);
    else if (st.tab === 'staff') body = supportStaffHtml(st);
    else body = supportReportsHtml(st);

    host.innerHTML =
      '<div class="view">' +
      '  <div class="row-between"><div class="row-wrap">' + tabs.map(function (t) {
        return '<button type="button" class="btn ' + (st.tab === t.id ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-support-tab="' + t.id + '">' + esc(t.label) + '</button>';
      }).join('') + '</div><span class="small muted">Signed in as ' + esc(acct.fullName) + ' ' + roleBadge(role(), true) + '</span></div>' +
      '  <div id="support-body">' + body + '</div>' +
      '  <section class="panel"><div class="panel-head"><div class="panel-title">Role capabilities on the real API</div></div><div class="panel-body"><div class="cap-list">' +
      ROLES.map(function (r) {
        var caps = {
          CUSTOMER: 'Wallet, quotes, payments (own wallet), top-ups by card',
          AGENT: 'Customer capabilities + <code>POST /topups/agent-cash</code> for customers',
          SUPPORT: '<code>GET /support/payments/:reference</code>, <code>POST /support/accounts/:id/block|unblock</code>',
          FINANCE_ANALYST: '<code>POST /reconciliation/settlements/:billerCode</code>',
          ADMIN: 'All Support/Finance tools + <code>GET /audit-logs</code>, <code>GET /admin/reports/daily-totals</code>, catalog &amp; config admin',
          AUDITOR: '<code>GET /audit-logs</code> (read-only)',
        }[r];
        return '<div class="cap-item"><div class="row-wrap"><strong>' + esc(r) + '</strong>' + (r === role() ? '<span class="badge badge-info badge-sm">you</span>' : '') + '<span class="muted">' + caps + '</span></div></div>';
      }).join('') +
      '</div></div></section>' +
      '</div>';

    Array.prototype.forEach.call(host.querySelectorAll('[data-support-tab]'), function (b) {
      b.addEventListener('click', function () {
        syncSettlementForm();
        VS.support.tab = b.getAttribute('data-support-tab');
        VS.support.error = null; VS.support.notice = null;
        renderSupport(host);
      });
    });
    bindSupportTab(host);
    bindSupportAudit(host);
    bindSupportCatalog(host);
    bindSupportConfig(host);
    bindSupportBatch(host);
    bindSupportVerification(host);
    bindSupportStaff(host);
    bindSupportReports(host);
  }

  // ---- Lookup ----
  function supportLookupHtml(st) {
    var lk = st.lookup;
    var out = '';
    if (st.lookupError) out += errorBanner(st.lookupError, 'Lookup failed');
    if (lk && lk.payment) {
      var p = lk.payment;
      out += '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + statusBadge(up(p.state || p.payment_state)) + '<span class="mono">' + esc(p.payment_ref || '—') + '</span></div><div class="panel-sub">' + esc(p.biller_code || '') + ' · ' + esc(p.biller_name || '') + '</div></div><div class="panel-actions"><button type="button" class="btn btn-primary btn-sm" id="sp-open-timeline">' + icon('clock') + 'Open full timeline →</button></div></div>' +
        '<div class="panel-body"><div class="meta-grid">' +
        kv('Payment ID', p.id, true) + kv('Quote ID', p.quote_id, true) + kv('Subscriber', p.subscriber_identifier, true) + kv('Biller reference', p.biller_reference || '—', true) +
        kv('Principal', p.principal_amount !== undefined ? p.principal_amount + ' ' + (p.currency || 'EGP') : '—') + kv('Fee', p.service_fee) + kv('Total', p.total_amount) + kv('Commission', p.commission_amount) +
        kv('Customer', (p.customer_name || '—') + (p.customer_mobile ? ' · ' + p.customer_mobile : '') + (p.customer_id ? ' (#' + p.customer_id + ')' : '')) +
        kv('Payer wallet', p.payer_wallet_id, true) + kv('Cairo business date', p.cairo_business_date) +
        kv('Created at', fmtDateTime(p.created_at)) + kv('Finalized at', fmtDateTime(p.finalized_at)) +
        kv('Failure reason', p.failure_reason || '—') +
        '</div>' +
        '<div class="row-wrap"><span class="badge badge-neutral badge-sm">transitions: ' + ((lk.transitions || []).length) + '</span><span class="badge badge-neutral badge-sm">ledger entries: ' + ((lk.ledgerEntries || []).length) + '</span><span class="badge badge-neutral badge-sm">callbacks: ' + ((lk.callbacks || []).length) + '</span><span class="badge badge-neutral badge-sm">requery attempts: ' + ((lk.requeryAttempts || []).length) + '</span><span class="badge badge-neutral badge-sm">notifications: ' + ((lk.notifications || []).length) + '</span><span class="badge badge-neutral badge-sm">settlement rows: ' + ((lk.settlementReferences || []).length) + '</span></div>' +
        '</div><div class="panel-foot">This is the same payload as <code>GET /support/payments/:reference</code>; open the full timeline to see transitions, ledger postings, callbacks and requery attempts.</div></section>';
    }
    return '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Payment lookup by reference</div><div class="panel-sub"><code>GET /support/payments/:reference</code> · SUPPORT role · reference may be a PayLink paymentRef or a biller reference.</div></div></div>' +
      '<div class="panel-body">' +
      '  <div class="field"><label for="sp-ref">Reference <span class="required">*</span></label><div class="input-row"><input id="sp-ref" class="mono" value="' + attr(st.lookupRef || '') + '" placeholder="PAY-… or biller reference" spellcheck="false" autocomplete="off" /><button type="button" class="btn btn-primary" id="sp-lookup">' + icon('search') + 'Look up</button></div>' +
      '  <div class="hint">Common errors: <code>404 PAYMENT_REFERENCE_NOT_FOUND</code> when nothing matches, <code>409</code> when a biller reference is ambiguous.</div></div>' +
      (recentPayments.length ? '<div class="row-wrap"><span class="small muted">Recent references from this browser:</span>' + recentPayments.slice(0, 6).map(function (x) { return '<button type="button" class="btn btn-ghost btn-sm mono" data-sp-pick="' + attr(x.paymentRef) + '">' + esc(short(x.paymentRef, 22)) + '</button>'; }).join('') + '</div>' : '') +
      '</div>' +
      (st.lookupBusy ? '<div class="panel-foot">' + loadingBlock('Looking up ' + (st.lookupRef || '') + '…') + '</div>' : '') +
      '</section>' +
      (out || '<div class="locked-note">' + icon('info') + '<div><strong>Nothing loaded yet</strong>Enter a payment reference and choose <em>Look up</em>.</div></div>');
  }

  // ---- Accounts block/unblock ----
  function supportAccountsHtml(st) {
    var out = '';
    if (st.blockError) out += errorBanner(st.blockError, 'Account action failed');
    if (st.blockResult) {
      var r = st.blockResult.data;
      out += '<div class="result-card success"><div class="result-head"><div class="result-title">' + icon('check') + 'Account action applied <span class="badge badge-success badge-sm">HTTP ' + esc(st.blockResult.status) + '</span></div></div>' +
        '<div class="meta-grid">' +
        (r && typeof r === 'object' ? Object.keys(r).slice(0, 12).map(function (k) { return kv(k, typeof r[k] === 'object' ? pretty(r[k]) : r[k], /id|mobile/i.test(k)); }).join('') : kv('Result', String(r))) +
        '</div>' +
        '<details class="disclosure"><summary>Raw response</summary><div class="disclosure-body"><pre class="code-block">' + esc(pretty(r)) + '</pre></div></details>' +
        '<div class="hint">Account actions are audit-logged by the backend, and the reason is mandatory (5–255 characters).</div></div>';
    }
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Block or unblock an account</div><div class="panel-sub"><code>POST /support/accounts/:id/block</code> or <code>/unblock</code> · SUPPORT role · body <code>{ reason }</code> (5–255 chars).</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="sp-account-form" novalidate>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('sp-acct-id', 'Account ID', { value: st.acctId || '', mono: true, placeholder: 'e.g. 7', required: true, hint: 'Numeric account id. Customer accounts created via registration: ids are shown in the signed-in account panel; ask the customer for their mobile and use the DB/admin to find the id.' }) +
           fieldHtml('sp-acct-action', 'Action', { type: 'select', options: [{ value: 'block', label: 'Block — POST /support/accounts/:id/block' }, { value: 'unblock', label: 'Unblock — POST /support/accounts/:id/unblock' }], value: st.acctAction || 'block' }) +
      '    </div>' +
           fieldHtml('sp-acct-reason', 'Reason', { type: 'textarea', value: st.acctReason || '', placeholder: 'e.g. Customer reported suspicious activity on this account', required: true, rows: 3, hint: 'Minimum 5 characters, maximum 255. Stored in the audit trail.' }) +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="sp-acct-submit">' + icon('shield') + 'Apply account action</button></div>' +
      '  </form></div>' +
      '  <div class="panel-foot">Blocked accounts receive <code>403 ACCOUNT_BLOCKED</code> on login/payment attempts until unblocked. Blocking an already-blocked account is an idempotent no-op.</div>' +
      '</section>' +
      '<div class="stack">' + (out || '<div class="locked-note">' + icon('info') + '<div><strong>No action taken yet</strong>Enter the account id, pick block or unblock, give a reason and submit.</div></div>') + '</div>' +
      '</div>';
  }

  // ---- Settlement import ----
  function supportSettlementHtml(st) {
    var out = '';
    if (st.settleError) out += errorBanner(st.settleError, 'Settlement import failed');
    if (st.settleResult) {
      var r = st.settleResult.data || {};
      var sum = r.summary || {};
      var badgeCls = r.status === 'PROCESSED' ? 'badge-success' : r.status === 'DUPLICATE' ? 'badge-warning' : 'badge-danger';
      out += '<div class="result-card ' + (r.status === 'PROCESSED' ? 'success' : r.status === 'DUPLICATE' ? 'warn' : 'danger') + '">' +
        '<div class="result-head"><div class="result-title">' + icon(r.status === 'PROCESSED' ? 'check' : 'alert') + 'Import result <span class="badge ' + badgeCls + '"><span class="dot"></span>' + esc(r.status || '—') + '</span><span class="badge badge-outline badge-sm">HTTP ' + esc(st.settleResult.status) + '</span></div></div>' +
        (r.duplicate ? '<div class="result-reason">Duplicate file detected by hash — the import was a safe no-op.</div>' : '') +
        (r.fileId ? '<div class="hint">Settlement file ID: <span class="mono">' + esc(r.fileId) + '</span></div>' : '') +
        '<div class="summary-grid">' + Object.keys(sum).map(function (k) { return '<div class="summary-cell"><div class="k">' + esc(k) + '</div><div class="v">' + esc(sum[k]) + '</div></div>'; }).join('') + '</div>' +
        '<details class="disclosure"><summary>Raw response</summary><div class="disclosure-body"><pre class="code-block">' + esc(pretty(r)) + '</pre></div></details>' +
        '<div class="hint"><code>PROCESSED</code>: rows were applied. <code>DUPLICATE</code>: identical raw content was already imported (hash match). <code>INVALID</code>: only malformed lines were found.</div></div>';
    }
    var billerOpts = (st.billers && st.billers.length ? st.billers.map(function (b) { return b.code; }) : ['TOPUPNET', 'ELECTROCO', 'AQUACO', 'NETCO']).map(function (c) { return { value: c, label: c }; });
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Import biller settlement CSV</div><div class="panel-sub"><code>POST /reconciliation/settlements/:billerCode</code> · ADMIN / FINANCE_ANALYST · body <code>{ raw, businessDate? }</code>. Resolves UNKNOWN payments and records discrepancies; COMPLETED payments are never auto-changed.</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="st-settle-form" novalidate>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('st-biller', 'Biller code', { type: 'select', options: billerOpts, value: st.billerCode || 'TOPUPNET' }) +
           fieldHtml('st-bizdate', 'Business date (Cairo, optional)', { value: st.businessDate || '', placeholder: 'YYYY-MM-DD', mono: true, hint: 'Optional <code>YYYY-MM-DD</code>; when omitted the backend infers it from the file or Cairo today.' }) +
      '    </div>' +
           fieldHtml('st-raw', 'Settlement CSV content', { type: 'textarea', value: st.raw || '', mono: true, rows: 8, placeholder: CSV_EXAMPLE, required: true, hint: 'First row may be a header containing <code>payment_ref</code> / <code>paylinkreference</code> / <code>reference</code>. Columns: <code>paymentRef,status(PAID|FAILED|REFUSED),amount?,billerReference?</code>.' }) +
      '    <div class="input-row"><input type="file" id="st-file" accept=".csv,.txt,text/csv,text/plain" class="input" style="padding:6px" /><button type="button" class="btn btn-secondary btn-sm" id="st-example">Load example</button></div>' +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="st-settle-submit">' + icon('file') + 'Import settlement file</button><button type="button" class="btn btn-ghost btn-sm" id="st-settle-clear">Clear</button></div>' +
      '  </form>' +
      '  <div><div class="meta-label" style="margin-bottom:5px">Expected format (example)</div><div class="csv-example">' + esc(CSV_EXAMPLE) + '</div></div>' +
      '  </div>' +
      '  <div class="panel-foot">Importing the same content twice returns <code>DUPLICATE</code>. Rows for a payment still <code>UNKNOWN</code>: <code>PAID</code> → COMPLETED; <code>FAILED</code>/<code>REFUSED</code>/missing → FAILED then REFUNDED. Duplicate or malformed lines are reported as discrepancies in the summary.</div>' +
      '</section>' +
      '<div class="stack">' + (out || '<div class="locked-note">' + icon('info') + '<div><strong>No settlement imported yet</strong>Paste CSV text or pick a file, choose the biller and import. The summary from the API will appear here.</div></div>') +
      '<div class="locked-note">' + icon('info') + '<div><strong>How this links to payments</strong>After importing, look up the affected payment in the Timeline (SUPPORT) to see its new state and the <code>settlementReferences</code> section, which lists every discrepancy row tied to that payment.</div></div>' +
      '</div>' +
      '</div>';
  }

  function bindSupportTab(host) {
    var st = VS.support;
    // Lookup
    var lkBtn = document.getElementById('sp-lookup');
    if (lkBtn) {
      var doLookup = function () {
        st.lookupRef = trimmed('sp-ref');
        if (!st.lookupRef) { st.lookupError = { status: 0, data: { code: 'CLIENT_VALIDATION', message: 'Enter a payment reference to look up.' } }; renderSupport(host); return; }
        st.lookupBusy = true; st.lookupError = null; st.lookup = null; renderSupport(host);
        api('/support/payments/' + encodeURIComponent(st.lookupRef)).then(function (res) {
          st.lookupBusy = false;
          if (!res.ok) { st.lookupError = res; st.lookup = null; } else { st.lookupError = null; st.lookup = res.data; }
          renderSupport(host);
        });
      };
      lkBtn.addEventListener('click', doLookup);
      document.getElementById('sp-ref').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doLookup(); } });
    }
    Array.prototype.forEach.call(host.querySelectorAll('[data-sp-pick]'), function (b) {
      b.addEventListener('click', function () {
        VS.support.lookupRef = b.getAttribute('data-sp-pick'); VS.support.lookup = null; VS.support.lookupError = null;
        renderSupport(host);
        var btn = document.getElementById('sp-lookup'); if (btn) btn.click();
      });
    });
    var openTl = document.getElementById('sp-open-timeline');
    if (openTl) openTl.addEventListener('click', function () {
      var lk = VS.support.lookup;
      VS.timeline.ref = (lk && lk.payment && lk.payment.payment_ref) || VS.support.lookupRef || '';
      VS.timeline.result = lk; VS.timeline.error = null; VS.timeline.auto = false;
      window.location.hash = '#/timeline';
    });

    // Accounts
    var accForm = document.getElementById('sp-account-form');
    if (accForm) {
      accForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        st.acctId = trimmed('sp-acct-id'); st.acctAction = val('sp-acct-action'); st.acctReason = val('sp-acct-reason');
        st.blockError = null; st.blockResult = null;
        var btn = document.getElementById('sp-acct-submit'); setLoading(btn, true);
        api('/support/accounts/' + encodeURIComponent(st.acctId) + '/' + (st.acctAction === 'unblock' ? 'unblock' : 'block'), { method: 'POST', body: { reason: st.acctReason } }).then(function (res) {
          setLoading(btn, false);
          if (!res.ok) st.blockError = res; else { st.blockResult = res; st.blockReason = ''; }
          renderSupport(host);
        });
      });
    }

    // Settlement
    var settleForm = document.getElementById('st-settle-form');
    if (settleForm) {
      if (!st.billers) {
        api('/billers').then(function (res) {
          if (res.ok && res.data && Array.isArray(res.data.billers)) {
            st.billers = res.data.billers.map(function (b) { return { code: b.code, name: b.name }; });
            var sel = document.getElementById('st-biller');
            if (sel && sel.tagName === 'SELECT' && document.getElementById('st-raw')) {
              var cur = sel.value || st.billerCode || 'TOPUPNET';
              sel.innerHTML = st.billers.map(function (b) { return '<option value="' + attr(b.code) + '"' + (b.code === cur ? ' selected' : '') + '>' + esc(b.code) + ' — ' + esc(b.name) + '</option>'; }).join('');
            }
          }
        });
      }
      document.getElementById('st-example').addEventListener('click', function () {
        syncSettlementForm(); st.raw = CSV_EXAMPLE; renderSupport(host);
      });
      document.getElementById('st-settle-clear').addEventListener('click', function () {
        st.raw = ''; st.businessDate = ''; st.settleResult = null; st.settleError = null; renderSupport(host);
      });
      document.getElementById('st-file').addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        syncSettlementForm();
        var reader = new FileReader();
        reader.onload = function () { st.raw = String(reader.result || ''); st.billerCode = val('st-biller') || st.billerCode; renderSupport(host); toast('Loaded ' + file.name + ' (' + st.raw.length + ' chars)'); };
        reader.onerror = function () { toast('Could not read the selected file'); };
        reader.readAsText(file);
      });
      settleForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        syncSettlementForm();
        st.settleError = null; st.settleResult = null;
        var biller = st.billerCode || 'TOPUPNET';
        var body = { raw: st.raw };
        if (st.businessDate) body.businessDate = st.businessDate;
        var btn = document.getElementById('st-settle-submit'); setLoading(btn, true);
        api('/reconciliation/settlements/' + encodeURIComponent(biller), { method: 'POST', body: body }).then(function (res) {
          setLoading(btn, false);
          if (!res.ok) st.settleError = res; else st.settleResult = res;
          renderSupport(host);
        });
      });
    }
  }

  // ---- Audit logs ----
  function supportAuditHtml(st) {
    var f = st.auditFilters || {};
    var out = '';
    if (st.auditError) out += errorBanner(st.auditError, 'Audit search failed');
    if (st.audit) {
      var rows = (st.audit.data || []);
      if (!rows.length) out += emptyBlock('No audit events match', 'Try clearing some filters or widening the time window.', 'list');
      else {
        out += '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Reference</th><th>Trigger</th><th>Reason</th><th class="actions-cell">Payload</th></tr></thead><tbody>' +
          rows.map(function (e) {
            var payload = '';
            if (e.before !== null && e.before !== undefined) payload += 'BEFORE\n' + pretty(e.before) + '\n\n';
            if (e.after !== null && e.after !== undefined) payload += 'AFTER\n' + pretty(e.after) + '\n';
            return '<tr>' +
              '<td class="small nowrap">' + esc(fmtDateTime(e.createdAt)) + '</td>' +
              '<td class="small nowrap"><span class="badge badge-outline badge-sm">' + esc(e.actorType || '—') + '</span> ' + (e.actorId ? '<span class="mono">#' + esc(e.actorId) + '</span>' : '') + '</td>' +
              '<td><span class="badge badge-neutral badge-sm">' + esc(e.action || '—') + '</span></td>' +
              '<td class="small nowrap">' + esc(e.targetTable || '—') + (e.targetId ? ' <span class="mono">#' + esc(e.targetId) + '</span>' : '') + '</td>' +
              '<td class="mono small">' + esc(e.reference || '—') + '</td>' +
              '<td class="small">' + esc(e.triggerSource || '—') + '</td>' +
              '<td class="small break">' + esc(e.reason || '—') + '</td>' +
              '<td class="actions-cell">' + (payload ? '<details class="disclosure" style="min-width:240px;text-align:left"><summary>before / after</summary><div class="disclosure-body"><pre class="code-block">' + esc(payload) + '</pre></div></details>' : '<span class="muted small">—</span>') + '</td>' +
              '</tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="row-between"><span class="small muted">Page ' + esc(st.audit.page) + ' · ' + rows.length + ' events · limit ' + esc(st.audit.limit) + '</span>' +
          '<div class="row-wrap"><button type="button" class="btn btn-secondary btn-sm" id="au-prev"' + (Number(st.audit.page) <= 1 ? ' disabled' : '') + '>← Previous</button><button type="button" class="btn btn-secondary btn-sm" id="au-next"' + (!st.audit.hasNext ? ' disabled' : '') + '>Next →</button></div></div>';
      }
    }
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Search audit logs</div><div class="panel-sub"><code>GET /audit-logs</code> · ADMIN / AUDITOR · paginated, newest first when <code>order=desc</code>.</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="au-form" novalidate>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('au-reference', 'Reference', { value: f.reference || '', mono: true, placeholder: 'PAY-…', optional: true }) +
           fieldHtml('au-action', 'Action', { value: f.action || '', placeholder: 'e.g. LOGIN_SUCCEEDED', optional: true }) +
           fieldHtml('au-actor', 'Actor ID', { value: f.actorId || '', mono: true, placeholder: 'e.g. 7', optional: true }) +
           fieldHtml('au-target', 'Target table', { value: f.targetTable || '', placeholder: 'e.g. payments', optional: true }) +
      '    </div>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('au-from', 'From (local time)', { type: 'datetime-local', value: f.from || '', optional: true }) +
           fieldHtml('au-to', 'To (local time)', { type: 'datetime-local', value: f.to || '', optional: true }) +
      '    </div>' +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="au-submit">' + icon('search') + 'Search</button><button type="button" class="btn btn-ghost btn-sm" id="au-clear">Reset filters</button><span class="hint">Times are converted to ISO date-times (inclusive bounds).</span></div>' +
      '  </form>' +
      '  </div><div class="panel-foot">Audit log rows are append-only records written by backend triggers/services (logins, payments, blocks, reconciliation imports, admin config changes).</div>' +
      '</section>' +
      '<div class="stack">' + (st.auditBusy ? '<section class="panel">' + loadingBlock('Searching audit logs…') + '</section>' : '') + (out || '<div class="locked-note">' + icon('info') + '<div><strong>No search run yet</strong>Set optional filters and choose <em>Search</em>. With no filters the endpoint returns the default page of events.</div></div>') + '</div>' +
      '</div>';
  }

  function bindSupportAudit(host) {
    var st = VS.support;
    var form = document.getElementById('au-form');
    if (!form) return;
    function run(page) {
      var f = st.auditFilters || {};
      var qs = ['page=' + page, 'limit=20', 'order=' + (f.order || 'desc')];
      if (f.reference) qs.push('reference=' + encodeURIComponent(f.reference));
      if (f.action) qs.push('action=' + encodeURIComponent(f.action));
      if (f.actorId) qs.push('actorId=' + encodeURIComponent(f.actorId));
      if (f.targetTable) qs.push('targetTable=' + encodeURIComponent(f.targetTable));
      if (f.fromIso) qs.push('from=' + encodeURIComponent(f.fromIso));
      if (f.toIso) qs.push('to=' + encodeURIComponent(f.toIso));
      st.auditBusy = true; st.auditError = null; renderSupport(host);
      api('/audit-logs?' + qs.join('&')).then(function (res) {
        st.auditBusy = false;
        if (!res.ok) { st.auditError = res; st.audit = null; } else { st.auditError = null; st.audit = res.data; }
        renderSupport(host);
      });
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      function iso(id) { var v = trimmed(id); if (!v) return ''; var d = new Date(v); return isNaN(d.getTime()) ? '' : d.toISOString(); }
      st.auditFilters = {
        reference: trimmed('au-reference'), action: trimmed('au-action'), actorId: trimmed('au-actor'), targetTable: trimmed('au-target'),
        from: trimmed('au-from'), to: trimmed('au-to'), fromIso: iso('au-from'), toIso: iso('au-to'), order: 'desc',
      };
      run(1);
    });
    document.getElementById('au-clear').addEventListener('click', function () {
      st.auditFilters = {}; st.audit = null; st.auditError = null; renderSupport(host);
    });
    var prev = document.getElementById('au-prev'), next = document.getElementById('au-next');
    if (prev) prev.addEventListener('click', function () { if (st.audit && Number(st.audit.page) > 1) run(Number(st.audit.page) - 1); });
    if (next) next.addEventListener('click', function () { if (st.audit && st.audit.hasNext) run(Number(st.audit.page) + 1); });
  }

  // ---- Admin catalog ----
  var BILLER_TYPE_OPTIONS = ['LIVE', 'BATCH'];
  var FEE_STRATEGY_OPTIONS = ['FIXED', 'PERCENT_MIN', 'TIERED'];
  var SERVICE_KIND_OPTIONS = ['ELECTRICITY', 'WATER', 'MOBILE_TOPUP', 'INTERNET'];

  function optionsOf(values, selected) {
    return values.map(function (v) { return { value: v, label: v === selected ? v + ' (current)' : v }; });
  }
  function statusOptions(active) {
    return [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }].map(function (o) {
      return { value: o.value, label: o.value === String(!!active) ? o.label + ' (current)' : o.label };
    });
  }
  function uiError(message) {
    return { status: 0, data: { code: 'CLIENT_VALIDATION', message: message } };
  }

  // Strategy-aware fee fields: the keys the billing fee strategies actually read.
  var FEE_FIELDS = {
    FIXED: [{ key: 'fee', label: 'Fee (EGP)', placeholder: '2.50', money: true }],
    PERCENT_MIN: [
      { key: 'rate', label: 'Rate (decimal)', placeholder: '0.015', money: false },
      { key: 'minimumFee', label: 'Minimum fee (EGP)', placeholder: '1.00', money: true },
    ],
    TIERED: [
      { key: 'threshold', label: 'Threshold (EGP)', placeholder: '200.00', money: true },
      { key: 'tier1Fee', label: 'Fee at/below threshold (EGP)', placeholder: '2.00', money: true },
      { key: 'tier2Fee', label: 'Fee above threshold (EGP)', placeholder: '4.00', money: true },
    ],
  };
  function feeStrategyId(scope) { return 'cat-' + scope + '-fee'; }
  function feeContainerId(scope) { return 'cat-' + scope + '-fee-fields'; }
  function feeFieldId(scope, key) { return 'fee-' + scope + '-' + key; }

  function feeFieldsInnerHtml(scope, strategy, config) {
    var fields = FEE_FIELDS[strategy] || FEE_FIELDS.FIXED;
    var cfg = config || {};
    return '<div class="form-grid cols-2">' + fields.map(function (f) {
      return fieldHtml(feeFieldId(scope, f.key), f.label, {
        value: cfg[f.key] !== undefined && cfg[f.key] !== null ? cfg[f.key] : '',
        placeholder: f.placeholder,
        mono: true,
        required: true,
      });
    }).join('') + '</div>' +
      '<div class="hint">Strategy <code>' + esc(strategy) + '</code> reads ' +
      (FEE_FIELDS[strategy] || []).map(function (f) { return '<code>' + esc(f.key) + '</code>'; }).join(', ') +
      (strategy === 'PERCENT_MIN' ? '. Rate is a decimal: <code>0.015</code> = 1.5%.' : '.') + '</div>';
  }

  function feeFieldsContainer(scope, strategy, config) {
    return '<div id="' + attr(feeContainerId(scope)) + '" data-strategy="' + attr(strategy) + '">' +
      feeFieldsInnerHtml(scope, strategy, config) + '</div>';
  }

  function readFeeConfig(scope, strategy) {
    var fields = FEE_FIELDS[strategy] || FEE_FIELDS.FIXED;
    var config = {};
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var value = trimmed(feeFieldId(scope, f.key));
      if (!value) return { error: f.label + ' is required for ' + strategy + '.' };
      var re = f.money ? /^\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,4})?$/;
      if (!re.test(value)) return { error: f.label + ' is not a valid ' + (f.money ? 'EGP amount (up to 2 dp)' : 'decimal (up to 4 dp)') + '.' };
      config[f.key] = value;
    }
    return { value: config };
  }

  function bindFeeStrategy(scope) {
    var select = document.getElementById(feeStrategyId(scope));
    if (!select) return;
    select.addEventListener('change', function () {
      var box = document.getElementById(feeContainerId(scope));
      if (!box) return;
      var previous = box.getAttribute('data-strategy') || 'FIXED';
      var values = {};
      (FEE_FIELDS[previous] || []).forEach(function (f) { values[f.key] = trimmed(feeFieldId(scope, f.key)); });
      box.setAttribute('data-strategy', select.value);
      box.innerHTML = feeFieldsInnerHtml(scope, select.value, values);
    });
  }

  function loadAdminCatalog(host) {
    var st = VS.support;
    st.catalogBusy = true;
    st.catalogError = null;
    renderSupport(host);
    api('/admin/billers').then(function (res) {
      st.catalogBusy = false;
      if (!res.ok) { st.catalogError = res; st.catalog = []; }
      else { st.catalogError = null; st.catalog = res.data || []; }
      renderSupport(host);
    });
  }

  function supportCatalogHtml(st) {
    if (st.catalogBusy && !st.catalog) return '<section class="panel">' + loadingBlock('Loading biller catalog…') + '</section>';
    var out = '';
    if (st.catalogError) out += errorBanner(st.catalogError, 'Catalog request failed');
    if (st.catalogNotice) out += bannerHtml('success', 'Catalog updated', st.catalogNotice);
    if (!st.catalog) return out || '<section class="panel">' + loadingBlock('Loading biller catalog…') + '</section>';

    var addForm = '<details class="disclosure"><summary>Add a biller</summary><div class="disclosure-body"><form class="form" id="cat-add-biller" novalidate>' +
      '<div class="form-grid cols-2">' +
        fieldHtml('cat-new-code', 'Biller code', { mono: true, required: true, placeholder: 'e.g. GASCO', hint: '2–30 characters: letters, digits or underscore.' }) +
        fieldHtml('cat-new-name', 'Name', { required: true, placeholder: 'e.g. GasCo' }) +
        fieldHtml('cat-new-type', 'Biller type', { type: 'select', options: optionsOf(BILLER_TYPE_OPTIONS), value: 'LIVE' }) +
        fieldHtml('cat-new-fee', 'Fee strategy', { type: 'select', options: optionsOf(FEE_STRATEGY_OPTIONS), value: 'FIXED' }) +
        fieldHtml('cat-new-active', 'Status', { type: 'select', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }], value: 'true' }) +
      '</div>' +
      feeFieldsContainer('new', 'FIXED', {}) +
      '<div class="form-actions"><button type="submit" class="btn btn-primary btn-sm">' + icon('plus') + 'Create biller</button></div>' +
      '</form></div></details>';

    var cards = st.catalog.map(function (b) {
      var bid = String(b.id);
      var services = b.services || [];
      var serviceForms = services.map(function (s) {
        var sid = String(s.id);
        return '<form class="form cat-service" data-cat-service="' + attr(bid + ':' + sid) + '" novalidate>' +
          '<div class="form-grid cols-2">' +
            fieldHtml('cat-s-' + bid + '-' + sid + '-name', 'Service name', { value: s.name, required: true }) +
            fieldHtml('cat-s-' + bid + '-' + sid + '-kind', 'Service kind', { type: 'select', options: optionsOf(SERVICE_KIND_OPTIONS, s.serviceKind), value: s.serviceKind }) +
            fieldHtml('cat-s-' + bid + '-' + sid + '-active', 'Service status', { type: 'select', options: statusOptions(s.isActive), value: String(!!s.isActive) }) +
          '</div>' +
          '<div class="form-actions"><span class="badge badge-outline badge-sm mono">' + esc(s.code) + '</span><button type="submit" class="btn btn-secondary btn-sm">' + icon('check') + 'Save service</button></div>' +
          '</form>';
      }).join('');

      var addService = '<details class="disclosure"><summary>Add a service to ' + esc(b.code) + '</summary><div class="disclosure-body"><form class="form" data-cat-add-service="' + attr(bid) + '" novalidate>' +
        '<div class="form-grid cols-2">' +
          fieldHtml('cat-as-' + bid + '-code', 'Service code', { mono: true, required: true, placeholder: 'e.g. GAS' }) +
          fieldHtml('cat-as-' + bid + '-name', 'Service name', { required: true, placeholder: 'e.g. Gas bill' }) +
          fieldHtml('cat-as-' + bid + '-kind', 'Service kind', { type: 'select', options: optionsOf(SERVICE_KIND_OPTIONS), value: SERVICE_KIND_OPTIONS[0] }) +
          fieldHtml('cat-as-' + bid + '-active', 'Status', { type: 'select', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }], value: 'true' }) +
        '</div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-secondary btn-sm">' + icon('plus') + 'Add service</button></div>' +
        '</form></div></details>';

      return '<section class="panel">' +
        '<div class="panel-head"><div><div class="panel-title"><span class="mono">' + esc(b.code) + '</span> ' + (b.isActive ? '<span class="badge badge-success badge-sm"><span class="dot"></span>Active</span>' : '<span class="badge badge-danger badge-sm"><span class="dot"></span>Disabled</span>') + '</div><div class="panel-sub">#' + esc(bid) + ' · ' + esc(b.billerType) + ' · ' + esc(b.feeStrategyType) + ' · ' + services.length + ' service(s)</div></div></div>' +
        '<div class="panel-body"><form class="form" data-cat-biller="' + attr(bid) + '" novalidate>' +
          '<div class="form-grid cols-2">' +
            fieldHtml('cat-b-' + bid + '-name', 'Name', { value: b.name, required: true }) +
            fieldHtml('cat-b-' + bid + '-type', 'Biller type', { type: 'select', options: optionsOf(BILLER_TYPE_OPTIONS, b.billerType), value: b.billerType }) +
            fieldHtml('cat-b-' + bid + '-fee', 'Fee strategy', { type: 'select', options: optionsOf(FEE_STRATEGY_OPTIONS, b.feeStrategyType), value: b.feeStrategyType }) +
            fieldHtml('cat-b-' + bid + '-active', 'Status', { type: 'select', options: statusOptions(b.isActive), value: String(!!b.isActive) }) +
          '</div>' +
          feeFieldsContainer('b-' + bid, b.feeStrategyType, b.feeConfig || {}) +
          '<div class="form-actions"><button type="submit" class="btn btn-primary btn-sm">' + icon('check') + 'Save biller</button></div>' +
        '</form>' +
        (serviceForms ? '<div class="stack-sm" style="margin-top:14px"><div class="meta-label">Services</div>' + serviceForms + '</div>' : '<div class="hint" style="margin-top:10px">No services yet.</div>') +
        '<div style="margin-top:10px">' + addService + '</div>' +
        '</div></section>';
    }).join('');

    return out + '<div class="row-wrap" style="margin-bottom:10px"><button type="button" class="btn btn-secondary btn-sm" id="cat-reload">' + icon('refresh') + 'Reload catalog</button></div>' +
      '<div class="stack">' + addForm + cards + '</div>';
  }

  function afterCatalogMutation(res, host) {
    var st = VS.support;
    if (!res.ok) { st.catalogError = res; st.catalogNotice = null; renderSupport(host); return; }
    st.catalogError = null;
    st.catalogNotice = 'Admin catalog change saved and audited.';
    st.catalog = null;
    loadAdminCatalog(host);
  }

  function bindSupportCatalog(host) {
    var st = VS.support;
    if (st.tab !== 'catalog') return;
    if (!st.catalog && !st.catalogBusy) { loadAdminCatalog(host); return; }

    var reload = document.getElementById('cat-reload');
    if (reload) reload.addEventListener('click', function () { st.catalog = null; st.catalogError = null; loadAdminCatalog(host); });

    bindFeeStrategy('new');
    (st.catalog || []).forEach(function (b) { bindFeeStrategy('b-' + String(b.id)); });

    var add = document.getElementById('cat-add-biller');
    if (add) add.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var strategy = val('cat-new-fee');
      var fee = readFeeConfig('new', strategy);
      if (fee.error) { st.catalogError = uiError(fee.error); renderSupport(host); return; }
      api('/admin/billers', {
        method: 'POST',
        body: {
          code: trimmed('cat-new-code'), name: trimmed('cat-new-name'),
          billerType: val('cat-new-type'), feeStrategyType: strategy,
          feeConfig: fee.value,
          isActive: val('cat-new-active') === 'true',
        },
      }).then(function (res) { afterCatalogMutation(res, host); });
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-cat-biller]'), function (form) {
      var bid = form.getAttribute('data-cat-biller');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var strategy = val('cat-b-' + bid + '-fee');
        var fee = readFeeConfig('b-' + bid, strategy);
        if (fee.error) { st.catalogError = uiError(fee.error); renderSupport(host); return; }
        api('/admin/billers/' + encodeURIComponent(bid), {
          method: 'PATCH',
          body: {
            name: trimmed('cat-b-' + bid + '-name'),
            billerType: val('cat-b-' + bid + '-type'),
            feeStrategyType: strategy,
            feeConfig: fee.value,
            isActive: val('cat-b-' + bid + '-active') === 'true',
          },
        }).then(function (res) { afterCatalogMutation(res, host); });
      });
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-cat-service]'), function (form) {
      var parts = String(form.getAttribute('data-cat-service')).split(':');
      var bid = parts[0], sid = parts[1];
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        api('/admin/billers/' + encodeURIComponent(bid) + '/services/' + encodeURIComponent(sid), {
          method: 'PATCH',
          body: {
            name: trimmed('cat-s-' + bid + '-' + sid + '-name'),
            serviceKind: val('cat-s-' + bid + '-' + sid + '-kind'),
            isActive: val('cat-s-' + bid + '-' + sid + '-active') === 'true',
          },
        }).then(function (res) { afterCatalogMutation(res, host); });
      });
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-cat-add-service]'), function (form) {
      var bid = form.getAttribute('data-cat-add-service');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        api('/admin/billers/' + encodeURIComponent(bid) + '/services', {
          method: 'POST',
          body: {
            code: trimmed('cat-as-' + bid + '-code'),
            name: trimmed('cat-as-' + bid + '-name'),
            serviceKind: val('cat-as-' + bid + '-kind'),
            isActive: val('cat-as-' + bid + '-active') === 'true',
          },
        }).then(function (res) { afterCatalogMutation(res, host); });
      });
    });
  }

  // ---- Runtime configuration ----
  function loadAdminConfig(host) {
    var st = VS.support;
    st.configBusy = true;
    st.configError = null;
    renderSupport(host);
    api('/admin/config').then(function (res) {
      st.configBusy = false;
      if (!res.ok) { st.configError = res; st.config = []; }
      else { st.configError = null; st.config = res.data || []; }
      renderSupport(host);
    });
  }

  function supportConfigHtml(st) {
    if (st.configBusy && !st.config) return '<section class="panel">' + loadingBlock('Loading runtime configuration…') + '</section>';
    var out = '';
    if (st.configError) out += errorBanner(st.configError, 'Configuration request failed');
    if (st.configNotice) out += bannerHtml('success', 'Configuration updated', st.configNotice);
    if (!st.config) return out || '<section class="panel">' + loadingBlock('Loading runtime configuration…') + '</section>';

    var rows = st.config.map(function (e) {
      var editable = !!e.isRuntimeEditable;
      return '<tr>' +
        '<td class="mono small">' + esc(e.key) + '<div class="small muted">updated ' + esc(fmtDateTime(e.updatedAt)) + (e.updatedBy ? ' by #' + esc(e.updatedBy) : '') + '</div></td>' +
        '<td><input id="cfg-' + attr(e.key) + '" class="mono" value="' + attr(e.value) + '"' + (editable ? '' : ' disabled') + ' /></td>' +
        '<td>' + (editable ? '<span class="badge badge-success badge-sm">editable</span>' : '<span class="badge badge-neutral badge-sm">protected</span>') + '</td>' +
        '<td class="actions-cell">' + (editable ? '<button type="button" class="btn btn-secondary btn-sm" data-cfg-save="' + attr(e.key) + '">' + icon('check') + 'Save</button>' : '<span class="small muted">static rule</span>') + '</td>' +
        '</tr>';
    }).join('');

    return out + '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Runtime configuration</div><div class="panel-sub"><code>GET /admin/config</code> · <code>PATCH /admin/config/:key</code> · ADMIN only. Fees, promotions and payment/top-up limits are editable; core rules are protected.</div></div><div class="panel-actions"><button type="button" class="btn btn-secondary btn-sm" id="cfg-reload">' + icon('refresh') + 'Reload</button></div></div>' +
      '<div class="panel-body">' +
      fieldHtml('cfg-reason', 'Reason (required for every save)', { value: st.configReason || '', placeholder: 'e.g. Lower Basic daily limit for pilot', required: true, hint: 'Minimum 5 characters. Stored in the audit trail.' }) +
      '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>Key</th><th>Value</th><th>State</th><th class="actions-cell">Action</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '</div><div class="panel-foot">Changes are read by the running API on the next request; no redeploy or restart is needed.</div></section>' +
      '</div>';
  }

  function bindSupportConfig(host) {
    var st = VS.support;
    if (st.tab !== 'config') return;
    if (!st.config && !st.configBusy) { loadAdminConfig(host); return; }
    var reload = document.getElementById('cfg-reload');
    if (reload) reload.addEventListener('click', function () { st.config = null; st.configError = null; loadAdminConfig(host); });
    Array.prototype.forEach.call(host.querySelectorAll('[data-cfg-save]'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-cfg-save');
        var reason = trimmed('cfg-reason');
        st.configReason = reason;
        if (reason.length < 5) { st.configError = uiError('Enter a reason of at least 5 characters before saving.'); renderSupport(host); return; }
        btn.disabled = true;
        api('/admin/config/' + encodeURIComponent(key), { method: 'PATCH', body: { value: val('cfg-' + key), reason: reason } }).then(function (res) {
          if (!res.ok) {
            st.configError = res;
            st.configNotice = null;
            renderSupport(host);
            return;
          }
          st.configError = null;
          st.configNotice = 'Saved ' + key + '.';
          st.config = null;
          loadAdminConfig(host);
        });
      });
    });
  }

  // ---- Batch payments (BATCH billers) ----
  function loadBatchBillers(host) {
    var st = VS.support;
    if (st.billers !== null) return;
    st.billers = []; // re-entry guard; replaced when the catalog arrives
    api('/billers').then(function (res) {
      if (res.ok && res.data && Array.isArray(res.data.billers)) {
        st.billers = res.data.billers.map(function (b) { return { code: b.code, name: b.name }; });
        if (!st.batchBiller && st.billers.length) st.batchBiller = st.billers[0].code;
      } else {
        st.batchUploadError = res;
      }
      renderSupport(host);
    });
  }

  /** Turns the uploaded batch CSV into an editable result draft (all PAID by default). */
  function resultDraftFromBatch(csv) {
    var lines = String(csv || '').split(/\r?\n/).filter(function (line) { return line.trim(); });
    var out = ['paylinkReference,status,billerReference,amountPiasters'];
    for (var i = 1; i < lines.length; i++) {
      var cols = lines[i].split(',');
      if (cols.length < 4) continue;
      out.push([String(cols[0]).trim(), 'PAID', '', String(cols[3]).trim()].join(','));
    }
    return out.join('\n') + '\n';
  }

  function supportBatchHtml(st) {
    var out = '';
    if (st.batchUploadError) out += errorBanner(st.batchUploadError, 'Batch upload failed');
    if (st.batchResultError) out += errorBanner(st.batchResultError, 'Result import failed');
    var billerOpts = (st.billers || []).map(function (b) { return { value: b.code, label: b.code + ' — ' + b.name }; });
    var upload = st.batchUpload;
    var summary = st.batchSummary;
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Send a daily batch</div><div class="panel-sub"><code>POST /reconciliation/batches/:billerCode</code> · ADMIN / FINANCE_ANALYST. Choose the company (biller) that receives the batch. FundsHeld payments for the Cairo date move to SentToBiller.</div></div></div>' +
      '  <div class="panel-body">' +
      (st.billers === null ? loadingBlock('Loading billers…') :
        '<div class="form-grid cols-2">' +
          fieldHtml('bt-biller', 'Company (biller)', { type: 'select', options: billerOpts, value: st.batchBiller || (billerOpts[0] && billerOpts[0].value) || '' }) +
          fieldHtml('bt-date', 'Cairo business date', { value: st.batchDate || todayCairo(), placeholder: 'YYYY-MM-DD', mono: true, hint: 'Only payments on this business date are batched.' }) +
        '</div>' +
        '<div class="form-actions"><button type="button" class="btn btn-primary" id="bt-upload"' + (st.batchUploadBusy ? ' disabled' : '') + '>' + icon('send') + (st.batchUploadBusy ? 'Generating…' : 'Generate & upload batch') + '</button></div>' +
        '<div class="hint">The generated CSV is returned for you to hand to the company. Only <code>NETCO</code> has a result-file parser today; the batch upload works for any biller.</div>') +
      '</div></section>' +
      '<div class="stack">' +
      (upload
        ? '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('check') + ' Batch generated <span class="badge badge-success badge-sm">' + esc(upload.paymentCount) + ' payment(s)</span></div><div class="panel-sub"><span class="mono">' + esc(upload.batchFileName) + '</span> · ' + esc(upload.businessDate) + '</div></div></div>' +
          '<div class="panel-body"><pre class="code-block">' + esc(upload.csv) + '</pre></div></section>'
        : '') +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>Import the result file</div><div class="panel-sub"><code>POST /reconciliation/batches/:billerCode/results</code> · PAID completes, REFUSED refunds. Missing/malformed lines are flagged, never refunded.</div></div></div>' +
      '  <div class="panel-body">' +
      fieldHtml('bt-raw', 'Result CSV (editable)', { type: 'textarea', rows: 8, mono: true, value: st.batchRaw || '', placeholder: 'paylinkReference,status,billerReference,amountPiasters\nPL-...,PAID,NETCO-REF-1,20000', required: true, hint: 'Status accepts PAID/SUCCESS/CONFIRMED or REFUSED/FAILED/DECLINED. amountPiasters must match the payment principal.' }) +
      '    <div class="form-actions">' +
      (st.batchUpload ? '<button type="button" class="btn btn-secondary btn-sm" id="bt-generate-result">' + icon('file') + 'Generate editable result draft</button>' : '') +
      '<button type="button" class="btn btn-primary" id="bt-import"' + (st.batchResultBusy ? ' disabled' : '') + '>' + icon('send') + (st.batchResultBusy ? 'Importing…' : 'Import result file') + '</button></div>' +
      (summary ? '<div class="summary-grid">' + Object.keys(summary).map(function (k) { return '<div class="summary-cell"><div class="k">' + esc(k) + '</div><div class="v">' + esc(summary[k]) + '</div></div>'; }).join('') + '</div>' : '') +
      '  </div></section>' +
      '</div></div>';
  }

  function bindSupportBatch(host) {
    var st = VS.support;
    if (st.tab !== 'batch') return;
    if (!st.billers) { loadBatchBillers(host); return; }
    var upload = document.getElementById('bt-upload');
    if (upload) upload.addEventListener('click', function () {
      var code = val('bt-biller');
      st.batchBiller = code;
      st.batchDate = trimmed('bt-date') || todayCairo();
      st.batchUploadBusy = true; st.batchUploadError = null; st.batchUpload = null; st.batchSummary = null;
      renderSupport(host);
      api('/reconciliation/batches/' + encodeURIComponent(code), { method: 'POST', body: { businessDate: st.batchDate } }).then(function (res) {
        st.batchUploadBusy = false;
        if (!res.ok) st.batchUploadError = res; else st.batchUpload = res.data;
        renderSupport(host);
      });
    });
    var gen = document.getElementById('bt-generate-result');
    if (gen) gen.addEventListener('click', function () {
      st.batchRaw = resultDraftFromBatch(st.batchUpload && st.batchUpload.csv);
      st.batchSummary = null;
      st.batchResultError = null;
      renderSupport(host);
    });
    var imp = document.getElementById('bt-import');
    if (imp) imp.addEventListener('click', function () {
      var code = val('bt-biller');
      var raw = val('bt-raw');
      st.batchBiller = code; st.batchRaw = raw;
      if (!raw.trim()) { st.batchResultError = uiError('Paste the result CSV before importing.'); renderSupport(host); return; }
      st.batchResultBusy = true; st.batchResultError = null; st.batchSummary = null;
      renderSupport(host);
      api('/reconciliation/batches/' + encodeURIComponent(code) + '/results', { method: 'POST', body: { raw: raw, businessDate: st.batchDate } }).then(function (res) {
        st.batchResultBusy = false;
        if (!res.ok) st.batchResultError = res; else st.batchSummary = res.data;
        renderSupport(host);
      });
    });
  }

  // ---- Verification requests ----
  function loadVerificationRequests(host) {
    var st = VS.support;
    st.verifBusy = true; st.verifError = null;
    renderSupport(host);
    api('/admin/verification-requests?status=PENDING').then(function (res) {
      st.verifBusy = false;
      if (!res.ok) { st.verifError = res; st.verifRequests = []; }
      else { st.verifRequests = res.data || []; }
      renderSupport(host);
    });
  }

  function supportVerificationHtml(st) {
    var out = '';
    if (st.verifError) out += errorBanner(st.verifError, 'Verification request failed');
    if (st.directError) out += errorBanner(st.directError, 'Direct verification failed');
    if (st.directResult) out += bannerHtml('success', 'Account verified', 'Account #' + esc(st.directResult.id) + ' is now ' + esc(st.directResult.verificationLevel) + '.');
    if (st.verifResult) out += bannerHtml('success', 'Request ' + esc(st.verifResult.status), 'Request #' + esc(st.verifResult.id) + ' for account #' + esc(st.verifResult.accountId) + '.');

    var list;
    if (st.verifRequests === null) list = loadingBlock('Loading pending requests…');
    else if (!st.verifRequests.length) list = emptyBlock('No pending requests', 'Customers have not requested a Verified upgrade.', 'user');
    else list = st.verifRequests.map(function (r) {
      return '<div class="attempt-row"><span class="idx">#' + esc(r.id) + '</span>' +
        '<span class="badge badge-warning badge-sm">' + esc(r.status) + '</span>' +
        '<span>account <span class="mono">#' + esc(r.accountId) + '</span></span>' +
        '<span class="muted small">' + esc(fmtDateTime(r.requestedAt)) + '</span>' +
        (r.note ? '<span class="small break">' + esc(r.note) + '</span>' : '') +
        '<span class="row-wrap"><button type="button" class="btn btn-primary btn-sm" data-vf-approve="' + attr(r.id) + '">Approve</button>' +
        '<button type="button" class="btn btn-danger-soft btn-sm" data-vf-decline="' + attr(r.id) + '">Decline</button></span></div>';
    }).join('');

    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Verify an account directly</div><div class="panel-sub"><code>PATCH /accounts/:id/verification</code> · ADMIN · Basic → Verified without a customer request.</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="vf-direct-form" novalidate>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('vf-account', 'Account ID', { mono: true, required: true, placeholder: 'e.g. 7' }) +
           fieldHtml('vf-reason', 'Reason', { required: true, placeholder: 'e.g. KYC documents reviewed', hint: '5–255 characters, stored in the audit trail.' }) +
      '    </div>' +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="vf-verify"' + (st.directBusy ? ' disabled' : '') + '>' + icon('shield') + 'Verify account</button></div>' +
      '  </form></div></section>' +
      '<div class="stack">' + out +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>Pending Basic → Verified requests</div><div class="panel-sub"><code>GET /admin/verification-requests?status=PENDING</code> · approve or decline with an audited reason.</div></div><div class="panel-actions"><button type="button" class="btn btn-secondary btn-sm" id="vf-reload">' + icon('refresh') + 'Reload</button></div></div>' +
      '  <div class="panel-body">' +
           fieldHtml('vf-decision-reason', 'Decision reason (used by approve/decline)', { value: st.verifReason || '', placeholder: 'e.g. KYC documents reviewed', required: true }) +
      '    <div class="stack-sm">' + list + '</div>' +
      '  </div></section></div></div>';
  }

  function bindSupportVerification(host) {
    var st = VS.support;
    if (st.tab !== 'verification') return;
    if (st.verifRequests === null && !st.verifBusy) { loadVerificationRequests(host); return; }

    var direct = document.getElementById('vf-direct-form');
    if (direct) direct.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var id = trimmed('vf-account'), reason = trimmed('vf-reason');
      st.directBusy = true; st.directError = null; st.directResult = null;
      api('/accounts/' + encodeURIComponent(id) + '/verification', { method: 'PATCH', body: { reason: reason } }).then(function (res) {
        st.directBusy = false;
        if (!res.ok) st.directError = res; else st.directResult = res.data;
        renderSupport(host);
      });
    });

    document.getElementById('vf-reload').addEventListener('click', function () { st.verifRequests = null; loadVerificationRequests(host); });

    function decide(id, decision) {
      var reason = trimmed('vf-decision-reason');
      st.verifReason = reason;
      if (reason.length < 5) { st.verifError = uiError('Enter a decision reason of at least 5 characters.'); renderSupport(host); return; }
      st.verifBusy = true; st.verifError = null; st.verifResult = null;
      api('/admin/verification-requests/' + encodeURIComponent(id) + '/' + decision, { method: 'POST', body: { reason: reason } }).then(function (res) {
        st.verifBusy = false;
        if (!res.ok) {
          st.verifError = res;
          renderSupport(host);
          return;
        }
        st.verifError = null;
        st.verifResult = res.data;
        st.verifRequests = null;
        loadVerificationRequests(host);
      });
    }
    Array.prototype.forEach.call(host.querySelectorAll('[data-vf-approve]'), function (b) {
      b.addEventListener('click', function () { decide(b.getAttribute('data-vf-approve'), 'approve'); });
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-vf-decline]'), function (b) {
      b.addEventListener('click', function () { decide(b.getAttribute('data-vf-decline'), 'decline'); });
    });
  }

  // ---- Staff accounts ----
  function supportStaffHtml(st) {
    var out = '';
    if (st.staffError) out += errorBanner(st.staffError, 'Account creation failed');
    if (st.staffResult) {
      out += '<div class="result-card success"><div class="result-head"><div class="result-title">' + icon('check') + 'Account created</div></div>' +
        '<div class="meta-grid">' +
        kv('Account ID', st.staffResult.id, true) + kv('Mobile', st.staffResult.mobile, true) +
        kv('Full name', st.staffResult.fullName) + kv('Role', st.staffResult.role) +
        kv('Verification', st.staffResult.verificationLevel) + kv('Status', st.staffResult.status) +
        '</div><div class="hint">The account can log in immediately with the password you set.</div></div>';
    }
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Create an agent / staff account</div><div class="panel-sub"><code>POST /admin/accounts</code> · ADMIN only · creates the account, login credential and wallet.</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="staff-form" novalidate>' +
      '    <div class="form-grid cols-2">' +
           fieldHtml('staff-mobile', 'Mobile number', { placeholder: '01xxxxxxxxx', required: true, inputmode: 'tel' }) +
           fieldHtml('staff-name', 'Full name', { placeholder: 'e.g. Agent Mona', required: true }) +
           fieldHtml('staff-password', 'Password', { type: 'password', required: true, hint: 'At least 8 characters with one letter and one digit.' }) +
           fieldHtml('staff-role', 'Role', { type: 'select', options: [{ value: 'AGENT', label: 'AGENT' }, { value: 'SUPPORT', label: 'SUPPORT' }, { value: 'FINANCE_ANALYST', label: 'FINANCE_ANALYST' }, { value: 'AUDITOR', label: 'AUDITOR' }], value: 'AGENT' }) +
      '    </div>' +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="staff-submit"' + (st.staffBusy ? ' disabled' : '') + '>' + icon('users') + (st.staffBusy ? 'Creating…' : 'Create account') + '</button></div>' +
      '  </form></div>' +
      '  <div class="panel-foot">Agents get their own wallet and can pay bills or top up customers with cash. Admin accounts cannot be created here.</div>' +
      '</section>' +
      '<div class="stack">' + (out || '<div class="locked-note">' + icon('info') + '<div><strong>No account created yet</strong>Fill in the form and choose <em>Create account</em>.</div></div>') + '</div>' +
      '</div>';
  }

  function bindSupportStaff(host) {
    var st = VS.support;
    var form = document.getElementById('staff-form');
    if (!form) return;
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var payload = {
        mobile: trimmed('staff-mobile'),
        fullName: trimmed('staff-name'),
        password: val('staff-password'),
        role: val('staff-role'),
      };
      st.staffBusy = true; st.staffError = null; st.staffResult = null;
      renderSupport(host);
      api('/admin/accounts', { method: 'POST', body: payload }).then(function (res) {
        st.staffBusy = false;
        if (!res.ok) st.staffError = res; else st.staffResult = res.data;
        renderSupport(host);
      });
    });
  }

  // ---- Daily totals ----
  function supportReportsHtml(st) {
    var out = '';
    if (st.dailyError) out += errorBanner(st.dailyError, 'Daily totals failed');
    if (st.daily) {
      var d = st.daily;
      var t = d.totals || {};
      var cells = Object.keys(t).map(function (k) { return '<div class="summary-cell"><div class="k">' + esc(k) + '</div><div class="v" style="font-size:15px">' + esc(t[k]) + '</div></div>'; }).join('');
      var rows = (d.billers || []).map(function (b) {
        return '<tr><td><strong>' + esc(b.billerCode) + '</strong><div class="small muted">' + esc(b.billerName || '') + '</div></td>' +
          '<td class="num">' + esc(b.completedCount) + '</td><td class="num">' + esc(b.completedPrincipal) + '</td><td class="num">' + esc(b.grossFees) + '</td><td class="num">' + esc(b.commissionsPaid) + '</td><td class="num">' + esc(b.netFees) + '</td>' +
          '<td class="num">' + esc(b.failedCount) + '</td><td class="num">' + esc(b.rejectedCount) + '</td><td class="num">' + esc(b.unknownCount) + '</td></tr>';
      }).join('');
      out += '<div class="result-card info"><div class="result-head"><div class="result-title">' + icon('receipt') + 'Cairo business date ' + esc(d.date) + ' <span class="badge badge-outline badge-sm">' + esc(d.timezone || 'Africa/Cairo') + '</span></div></div>' +
        (cells ? '<div class="summary-grid">' + cells + '</div>' : '') +
        (rows ? '<div class="table-wrap"><table class="table table-compact"><thead><tr><th>Biller</th><th class="num">Completed</th><th class="num">Principal</th><th class="num">Gross fees</th><th class="num">Commissions</th><th class="num">Net fees</th><th class="num">Failed</th><th class="num">Rejected</th><th class="num">Unknown</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : emptyBlock('No biller activity', 'No payments were recorded for this business date.', 'receipt')) +
        (d.totals && d.totals.completedPrincipal !== undefined ? '<div class="hint">Totals row: completed principal ' + esc(d.totals.completedPrincipal) + ' EGP · gross fees ' + esc(d.totals.grossFees) + ' EGP · net fees ' + esc(d.totals.netFees) + ' EGP.</div>' : '') +
        '</div>';
    }
    return '<div class="grid grid-admin">' +
      '<section class="panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Daily totals report</div><div class="panel-sub"><code>GET /admin/reports/daily-totals?date=YYYY-MM-DD</code> · ADMIN only · Cairo business date.</div></div></div>' +
      '  <div class="panel-body"><form class="form" id="rp-form" novalidate>' +
           fieldHtml('rp-date', 'Cairo business date', { value: st.dailyDate || todayCairo(), placeholder: 'YYYY-MM-DD', mono: true, required: true, hint: 'Defaults to today\'s date in Africa/Cairo.' }) +
      '    <div class="form-actions"><button type="submit" class="btn btn-primary" id="rp-submit">' + icon('search') + 'Load daily totals</button></div>' +
      '  </form></div>' +
      '  <div class="panel-foot">Completed principal, gross fees, agent commissions and net fees are exact EGP decimal strings, aggregated per biller for the Cairo business date.</div>' +
      '</section>' +
      '<div class="stack">' + (st.dailyBusy ? '<section class="panel">' + loadingBlock('Loading daily totals…') + '</section>' : '') + (out || '<div class="locked-note">' + icon('info') + '<div><strong>No report loaded yet</strong>Pick a date and choose <em>Load daily totals</em>.</div></div>') + '</div>' +
      '</div>';
  }

  function bindSupportReports(host) {
    var st = VS.support;
    var form = document.getElementById('rp-form');
    if (!form) return;
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      st.dailyDate = trimmed('rp-date') || todayCairo();
      st.dailyBusy = true; st.dailyError = null; renderSupport(host);
      api('/admin/reports/daily-totals?date=' + encodeURIComponent(st.dailyDate)).then(function (res) {
        st.dailyBusy = false;
        if (!res.ok) { st.dailyError = res; st.daily = null; } else { st.dailyError = null; st.daily = res.data; }
        renderSupport(host);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------
  function boot() {
    window.addEventListener('hashchange', function () { route(); });
    // Another tab (e.g. the Company Portal page accepting or declining a bill) changed the
    // stored payment state: re-fetch the wallet so balances reflect the capture / refund.
    window.addEventListener('storage', function (ev) {
      if (!ev || ev.key === null || ev.key === STORAGE_KEYS.recentPayments || ev.key === STORAGE_KEYS.lastPayment) {
        if (isLoggedIn() && canPayBills()) refreshWalletInBackground();
      }
    });
    if (isLoggedIn() && !session.expiresAt) {
      session.expiresAt = Date.now() + (Number(session.expiresIn) || 900) * 1000;
      setSession(session);
    }
    route();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
