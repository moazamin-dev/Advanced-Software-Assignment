/*
 * PayLink Company Portal (demo) — standalone page (ui/company.html).
 *
 * This page stands in for a biller's own back-office:
 *  - you choose the company you work for (companies come from the public biller
 *    catalog or are added locally on this page);
 *  - only requests addressed to the selected company's biller code are shown;
 *  - you accept or decline one of those requests, and the local UI server
 *    (ui/serve.js, POST /__sim/callback) signs and forwards the TopUpNet
 *    outcome callback to the PayLink API.
 *
 * No secrets are handled here: the HMAC signing key stays in ui/serve.js.
 * Nothing in this page is production behaviour.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  var STORAGE = {
    apiBase: 'paylink.ui.apiBase',
    recentPayments: 'paylink.ui.recentPayments',
    lastPayment: 'paylink.ui.lastPayment',
    companies: 'paylink.companyPortal.companies',
    selected: 'paylink.companyPortal.selected',
  };

  var STATE_LABELS = {
    INITIATED: 'Initiated', FUNDS_HELD: 'Funds Held', SENT_TO_BILLER: 'Sent to Biller',
    COMPLETED: 'Completed', FAILED: 'Failed', UNKNOWN: 'Unknown', REJECTED: 'Rejected', REFUNDED: 'Refunded',
  };
  var STATE_CLASSES = {
    INITIATED: 'state-initiated', FUNDS_HELD: 'state-funds_held', SENT_TO_BILLER: 'state-sent_to_biller',
    COMPLETED: 'state-completed', FAILED: 'state-failed', UNKNOWN: 'state-unknown', REJECTED: 'state-rejected', REFUNDED: 'state-refunded',
  };
  var FINAL_STATES = ['COMPLETED', 'FAILED', 'REJECTED', 'REFUNDED'];
  var FALLBACK_COMPANY = { code: 'TOPUPNET', name: 'TopUpNet', custom: false };

  var ICONS = {
    bolt: '<path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/>',
    building: '<path d="M4 21V5l8-3 8 3v16"/><path d="M9 21v-5h6v5"/><path d="M8 9h2M14 9h2M8 13h2M14 13h2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 6.3"/><path d="M20 5v6h-6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17.5v.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
    send: '<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4 18-7z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  };

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var attr = esc;

  function icon(name, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function loadJSON(key, fallback) {
    try { var raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function saveJSON(key, value) {
    try { if (value === null || value === undefined) window.localStorage.removeItem(key); else window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDateTime(v) {
    if (!v) return '—';
    var d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function pretty(v) { try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); } }

  function defaultBase() {
    var cfg = window.PAYLINK_CONFIG || {};
    return String(cfg.API_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  }
  function apiBase() {
    var saved = '';
    try { saved = window.localStorage.getItem(STORAGE.apiBase) || ''; } catch (e) { saved = ''; }
    return String(saved || defaultBase()).replace(/\/+$/, '');
  }

  var STATE_LABELS_U = STATE_LABELS;
  function up(v) { return String(v === null || v === undefined ? '' : v).toUpperCase(); }
  function isFinal(status) { return FINAL_STATES.indexOf(up(status)) !== -1; }
  function selectedCompany() {
    if (!state.selected) return null;
    return (state.companies || []).filter(function (c) { return c.code === state.selected; })[0] || null;
  }

  // ---------------------------------------------------------------------------
  // Stored data
  // ---------------------------------------------------------------------------
  function loadCompanies() {
    var list = loadJSON(STORAGE.companies, null);
    if (!Array.isArray(list)) return null;
    return list.filter(function (c) { return c && c.code && c.name; }).map(function (c) {
      return { code: up(c.code), name: String(c.name), custom: !!c.custom };
    });
  }
  function saveCompanies() { saveJSON(STORAGE.companies, state.companies || []); }
  function persistSelected() {
    try {
      if (state.selected) window.localStorage.setItem(STORAGE.selected, state.selected);
      else window.localStorage.removeItem(STORAGE.selected);
    } catch (e) { /* ignore */ }
  }
  function recentPayments() {
    var list = loadJSON(STORAGE.recentPayments, []);
    return Array.isArray(list) ? list.filter(function (p) { return p && typeof p === 'object' && p.paymentRef; }) : [];
  }
  function requestsFor(code) {
    var c = up(code);
    return recentPayments().filter(function (p) { return up(p.billerCode) === c; });
  }
  function openCount(reqs) { return (reqs || []).filter(function (p) { return !isFinal(p.status); }).length; }

  function applyStatusToLocal(paymentRef, status) {
    var list = recentPayments();
    var changed = false;
    list = list.map(function (p) {
      if (p.paymentRef === paymentRef) { changed = true; return Object.assign({}, p, { status: status }); }
      return p;
    });
    if (changed) saveJSON(STORAGE.recentPayments, list);
    var last = loadJSON(STORAGE.lastPayment, null);
    if (last && last.result && last.result.paymentRef === paymentRef) {
      last.result = Object.assign({}, last.result, { status: status });
      saveJSON(STORAGE.lastPayment, last);
    }
  }

  // ---------------------------------------------------------------------------
  // Biller catalog (public endpoint, used for seeding companies + suggestions)
  // ---------------------------------------------------------------------------
  function fetchCatalog() {
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 6000) : null;
    return fetch(apiBase() + '/catalog/billers', {
      method: 'GET', headers: { Accept: 'application/json' }, signal: controller ? controller.signal : undefined,
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error('GET /catalog/billers returned HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      var list = Array.isArray(data) ? data : ((data && (data.billers || data.data)) || []);
      var seen = {};
      var out = [];
      list.forEach(function (b) {
        if (!b || !b.code) return;
        var code = up(b.code);
        if (seen[code]) return;
        seen[code] = true;
        out.push({ code: code, name: String(b.name || code) });
      });
      return out;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }
  function catalogCompanies(list) {
    return list.map(function (b) { return { code: b.code, name: b.name, custom: false }; });
  }
  function catalogOptionsHtml() {
    var taken = {};
    (state.companies || []).forEach(function (c) { taken[c.code] = true; });
    return (state.catalog || []).filter(function (b) { return !taken[b.code]; }).map(function (b) {
      return '<option value="' + attr(b.code) + '">' + esc(b.name) + '</option>';
    }).join('');
  }
  function refreshDatalistDom() {
    var dl = document.getElementById('cp-catalog-codes');
    if (dl) dl.innerHTML = catalogOptionsHtml();
  }

  // ---------------------------------------------------------------------------
  // Page state
  // ---------------------------------------------------------------------------
  var state = {
    loading: true,
    companies: [],            // [{code, name, custom}]
    selected: null,           // company code being worked on
    catalog: [],              // [{code, name}] from GET /catalog/billers
    catalogBusy: false,
    catalogNotice: null,      // {kind, title, message}
    companyNotice: null,      // {kind, title, message}
    add: { open: false, name: '', code: '', error: null },
    selectedRef: null,        // request (paymentRef) selected from the current company's list
    action: 'CONFIRM',
    billerReference: '',
    busy: false,
    result: null,
    error: null,
    focusId: null,
    scrollToDecision: false,
  };

  // ---------------------------------------------------------------------------
  // Small view helpers
  // ---------------------------------------------------------------------------
  function bannerHtml(kind, title, message) {
    var ico = kind === 'success' ? 'check' : kind === 'error' ? 'alert' : kind === 'warning' ? 'alert' : 'info';
    return '<div class="banner banner-' + esc(kind) + '" role="' + (kind === 'error' || kind === 'warning' ? 'alert' : 'status') + '"><span class="banner-icon">' + icon(ico) + '</span><div class="banner-body"><div class="banner-title">' + esc(title) + '</div>' + (message ? '<div class="banner-message">' + esc(message) + '</div>' : '') + '</div></div>';
  }
  function errorBanner(err, prefix) {
    if (!err) return '';
    if (err.networkError) return bannerHtml('error', (prefix ? prefix + ' — ' : '') + 'Network error', err.networkError);
    var d = err.data || {};
    var title = (prefix ? prefix + ' — ' : '') + 'HTTP ' + (err.status || 0) + ' · ' + (d.code || 'ERROR');
    var message = d.message || 'Request failed.';
    var details = '';
    if (d.details) details = '<div class="banner-meta"><span class="badge badge-outline badge-sm mono">' + esc(pretty(d.details)) + '</span></div>';
    return '<div class="banner banner-error" role="alert"><span class="banner-icon">' + icon('alert') + '</span><div class="banner-body"><div class="banner-title">' + esc(title) + '</div><div class="banner-message">' + esc(message) + '</div>' + details + '</div></div>';
  }
  function statusBadge(status, small) {
    var s = up(status);
    if (!s) return '<span class="badge badge-neutral' + (small ? ' badge-sm' : '') + '">—</span>';
    var cls = STATE_CLASSES[s] || 'state-initiated';
    return '<span class="badge ' + cls + (small ? ' badge-sm' : '') + '"><span class="dot"></span>' + esc(STATE_LABELS_U[s] || s) + '</span>';
  }
  function kv(label, value, mono) {
    return '<div class="meta-item"><div class="meta-label">' + esc(label) + '</div><div class="meta-value' + (mono ? ' mono' : '') + '">' + (value === null || value === undefined || value === '' ? '—' : esc(value)) + '</div></div>';
  }
  function emptyBlock(title, text, ico) {
    return '<div class="empty"><span class="empty-ico">' + icon(ico || 'receipt') + '</span><strong>' + esc(title) + '</strong>' + (text ? '<span>' + esc(text) + '</span>' : '') + '</div>';
  }
  function loadingBlock(text) {
    return '<div class="loading-block"><span class="spinner"></span>' + esc(text || 'Loading…') + '</div>';
  }

  // ---------------------------------------------------------------------------
  // Pieces of the page
  // ---------------------------------------------------------------------------
  function demoBanner(selected) {
    return '<div class="banner banner-info"><span class="banner-icon">' + icon('building') + '</span><div class="banner-body">' +
      '<div class="banner-title">Demo simulator: this page stands in for the company\'s own back-office' + (selected ? ' — acting as ' + esc(selected.name) : '') + '</div>' +
      '<div class="banner-message">PayLink never asks a customer to "confirm" a payment — the company decides in its own system and notifies PayLink. Here the local UI server signs a TopUpNet outcome callback (<code>POST /callbacks/topupnet</code>, <code>X-Signature</code> HMAC-SHA256) and sends it to the API. Only the selected company\'s requests are shown and can be resolved.</div></div></div>';
  }

  function companyNavBtn(c, selected, reqs) {
    var open = openCount(reqs);
    return '<button type="button" class="nav-link company-nav-btn' + (selected ? ' active' : '') + '" data-cp-action="select-company" data-code="' + attr(c.code) + '" title="' + attr(c.name + ' (' + c.code + ')') + '">' +
      icon('building') +
      '<span class="company-nav-text"><strong>' + esc(c.name) + '</strong><small>' + esc(c.code) + (c.custom ? ' · added' : '') + '</small></span>' +
      (open ? '<span class="nav-count" title="' + open + ' open request' + (open === 1 ? '' : 's') + '">' + open + '</span>' : '') +
      '</button>';
  }

  function companyCard(c, reqs) {
    var open = openCount(reqs);
    var summary = reqs.length
      ? open + ' open · ' + reqs.length + ' total request' + (reqs.length === 1 ? '' : 's') + ' in this browser'
      : 'No requests in this browser yet';
    return '<button type="button" class="company-card" data-cp-action="select-company" data-code="' + attr(c.code) + '">' +
      '<span class="company-card-icon">' + icon('building') + '</span>' +
      '<span class="company-card-body"><strong>' + esc(c.name) + '</strong><span class="mono">' + esc(c.code) + (c.custom ? ' · added locally' : '') + '</span><small>' + esc(summary) + '</small></span>' +
      '<span class="company-card-go">' + icon('arrow') + '</span></button>';
  }

  function renderAddPanel() {
    var a = state.add;
    var catalogCodes = (state.catalog || []).map(function (b) { return b.code; });
    return '<section class="panel" id="cp-add-panel">' +
      '<div class="panel-head"><div><div class="panel-title"><span class="step-num">+</span>Add a company</div>' +
      '<div class="panel-sub">Register a company you work for. Requests are matched to a company by the biller code PayLink uses, so a company only ever sees requests carrying its own code.</div></div>' +
      '<div class="panel-actions"><button type="button" class="btn btn-secondary btn-sm" data-cp-action="sync"' + (state.catalogBusy ? ' disabled' : '') + '>' + icon('refresh') + (state.catalogBusy ? 'Syncing…' : 'Sync from biller catalog') + '</button></div></div>' +
      '<div class="panel-body">' +
      (a.error ? bannerHtml('error', 'Could not add the company', a.error) : '') +
      '<form id="cp-add-form" class="form" novalidate>' +
      '  <div class="form-grid cols-2">' +
      '    <div class="field"><label for="cp-add-name">Company name <span class="required">*</span></label><input id="cp-add-name" type="text" value="' + attr(a.name) + '" placeholder="e.g. Vodafone Egypt" maxlength="80" autocomplete="off" /></div>' +
      '    <div class="field"><label for="cp-add-code">Biller code <span class="required">*</span></label><input id="cp-add-code" class="mono" type="text" value="' + attr(a.code) + '" placeholder="e.g. VODAFONE" maxlength="32" autocomplete="off" spellcheck="false" list="cp-catalog-codes" /><datalist id="cp-catalog-codes">' + catalogOptionsHtml() + '</datalist>' +
      '      <div class="hint">The biller code PayLink uses for this company (2–32 characters: letters, digits, <code>_</code> or <code>-</code>). ' +
      (catalogCodes.length ? 'Catalog codes: ' + catalogCodes.map(function (c) { return '<code>' + esc(c) + '</code>'; }).join(', ') + '. ' : '') +
      'Any code is accepted here, but requests only appear when a PayLink payment uses that exact biller code.</div></div>' +
      '  </div>' +
      '  <div class="form-actions"><button type="submit" class="btn btn-primary" id="cp-add-submit">' + icon('plus') + 'Add company</button>' +
      '    <button type="button" class="btn btn-ghost btn-sm" data-cp-action="cancel-add">Cancel</button></div>' +
      '</form>' +
      '<div class="hint">Companies added here are stored only in this browser (<code>localStorage</code>). “Sync from biller catalog” adds billers returned by <code>GET ' + esc(apiBase() + '/catalog/billers') + '</code>.</div>' +
      '</div></section>';
  }

  function renderChooser(companies, reqsFor) {
    return '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('building') + 'Choose the company you work for</div>' +
      '<div class="panel-sub">Each company has its own request list. Pick a company to see and resolve only the requests addressed to it.</div></div></div>' +
      '<div class="panel-body">' +
      (companies.length
        ? '<div class="company-grid">' + companies.map(function (c) { return companyCard(c, reqsFor(c.code)); }).join('') + '</div>'
        : emptyBlock('No companies yet', 'Add the first company you work for below to get started.', 'building')) +
      '<div class="form-actions"><button type="button" class="btn btn-primary" data-cp-action="open-add">' + icon('plus') + 'Add a new company</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-cp-action="sync"' + (state.catalogBusy ? ' disabled' : '') + '>' + icon('refresh') + (state.catalogBusy ? 'Syncing…' : 'Sync from biller catalog') + '</button></div>' +
      '<div class="hint">Companies come from the public biller catalog (<code>GET /catalog/billers</code>) or from ones you add here. A company only ever sees requests whose biller code matches its own.</div>' +
      '</div></section>';
  }

  function renderRequestsPanel(company, reqs, selectedRef) {
    var open = openCount(reqs);
    var table;
    if (reqs.length) {
      table = '<div class="table-wrap"><table class="table table-compact request-table"><thead><tr><th>Request</th><th class="num">Total</th><th>Status</th><th class="actions-cell"></th></tr></thead><tbody>' +
        reqs.map(function (p) {
          var isSel = p.paymentRef === selectedRef;
          return '<tr' + (isSel ? ' class="selected-row"' : '') + '>' +
            '<td><div class="mono req-ref" title="Payment reference ' + attr(p.paymentRef) + '">' + esc(p.paymentRef) + '</div>' +
            '<div class="req-meta" title="Subscriber ' + attr(p.subscriberIdentifier || '—') + ' · requested ' + attr(fmtDateTime(p.at)) + '">' + esc(p.subscriberIdentifier || '—') + ' · ' + esc(fmtDateTime(p.at)) + '</div></td>' +
            '<td class="num">' + (p.total ? esc(p.total) + ' EGP' : '—') + '</td>' +
            '<td>' + statusBadge(p.status, true) + '</td>' +
            '<td class="actions-cell"><button type="button" class="btn ' + (isSel ? 'btn-primary' : 'btn-secondary') + ' btn-sm" data-cp-action="pick-request" data-ref="' + attr(p.paymentRef) + '"' + (isSel ? ' aria-current="true"' : '') + '>' + (isSel ? 'Selected' : 'Review') + '</button></td>' +
            '</tr>';
        }).join('') + '</tbody></table></div>';
    } else {
      table = emptyBlock('No requests for ' + company.name + ' yet', 'Requests appear here after a bill is paid to ' + company.name + ' (biller code ' + company.code + ') in the PayLink demo UI. Requests for any other company are never shown here.', 'receipt');
    }
    return '<section class="panel" id="cp-requests">' +
      '<div class="panel-head"><div><div class="panel-title">' + icon('receipt') + ' ' + esc(company.name) + ' requests <span class="badge badge-outline badge-sm mono">' + esc(company.code) + '</span></div>' +
      '<div class="panel-sub">Only requests whose biller code is <code>' + esc(company.code) + '</code> appear in this list. ' + reqs.length + ' request' + (reqs.length === 1 ? '' : 's') + ' · ' + open + ' open.</div></div></div>' +
      '<div class="panel-body">' + table +
      '<div class="hint">Request data comes from <code>POST /payments</code> results saved in this browser (the API has no company-facing payment list endpoint). Entries without a biller code or belonging to another company are excluded.</div>' +
      '</div></section>';
  }

  function renderDecisionPanel(company, req) {
    var head = '<div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Decide on a request</div>' +
      '<div class="panel-sub">Pick one of ' + esc(company.name) + '\'s requests from the list, then accept or decline it.</div></div></div>';
    if (!req) {
      return '<section class="panel" id="cp-decision">' + head +
        '<div class="panel-body"><div class="locked-note">' + icon('info') + '<div><strong>No request selected</strong>Select a request from the ' + esc(company.name) + ' request list first. Only this company\'s requests can be reviewed and resolved here.</div></div>' +
        '<div class="hint">Requires the local UI server (<code>npm run ui</code>) and <code>BILLER_CALLBACK_HMAC_SECRET</code> in the repo <code>.env</code>. The secret is read server-side by <code>ui/serve.js</code> and never sent to the browser.</div></div></section>';
    }
    var st = up(req.status);
    var html = '<section class="panel" id="cp-decision">' +
      '<div class="panel-head"><div><div class="panel-title"><span class="step-num">1</span>Decide on this request</div>' +
      '<div class="panel-sub">The company\'s decision is signed by <code>ui/serve.js</code> and sent to PayLink as a TopUpNet callback.</div></div></div>' +
      '<div class="panel-body">' +
      '<div class="req-card"><div class="req-card-head"><strong>Selected request</strong>' + statusBadge(st) + '</div>' +
      '<div class="meta-grid">' +
      kv('Payment reference', req.paymentRef, true) +
      kv('Subscriber', req.subscriberIdentifier || '—', true) +
      kv('Total', req.total ? req.total + ' EGP' : '—') +
      kv('Requested at', fmtDateTime(req.at)) +
      kv('Biller code', company.code, true) +
      '</div></div>';
    if (isFinal(st)) {
      html += '<div class="locked-note">' + icon('lock') + '<div><strong>This request is already ' + esc(STATE_LABELS_U[st] || st) + '</strong>It reached a final state, so there is nothing left for ' + esc(company.name) + ' to accept or decline. Pick another open request, or make a new payment to ' + esc(company.name) + ' in the PayLink demo UI.</div></div>';
    } else {
      if (st !== 'UNKNOWN') {
        html += '<div class="banner banner-warning"><span class="banner-icon">' + icon('info') + '</span><div class="banner-body"><div class="banner-title">Request is currently ' + esc(STATE_LABELS_U[st] || st) + '</div><div class="banner-message">The callback endpoint resolves <code>UNKNOWN</code> payments. If the payment is still in another non-final state, the API may answer deduped and record a conflict instead of changing it.</div></div></div>';
      }
      html += '<form id="cp-decision-form" class="form" novalidate>' +
        '<div class="field"><span class="field-label">Company decision <span class="required">*</span></span>' +
        '<div class="role-choice" id="cp-decision-choice">' +
        '<label class="role-option' + (state.action === 'CONFIRM' ? ' active' : '') + '" for="cp-accept"><input type="radio" id="cp-accept" name="cp-decision" value="CONFIRM"' + (state.action === 'CONFIRM' ? ' checked' : '') + ' /><span>Accept bill<small>CONFIRMED → payment COMPLETED (funds captured)</small></span></label>' +
        '<label class="role-option' + (state.action === 'DECLINE' ? ' active' : '') + '" for="cp-decline"><input type="radio" id="cp-decline" name="cp-decision" value="DECLINE"' + (state.action === 'DECLINE' ? ' checked' : '') + ' /><span>Decline bill<small>REFUSED → payment FAILED, then REFUNDED (funds released)</small></span></label>' +
        '</div><div class="hint">Accepting or declining frees the same biller + subscriber number again, so the customer can pay that bill with a new quote afterwards.</div></div>' +
        '<div class="field"><label for="cp-bref">Biller reference <span class="optional">optional</span></label><input id="cp-bref" class="mono" type="text" value="' + attr(state.billerReference) + '" placeholder="e.g. TOP-2026-0001" maxlength="128" autocomplete="off" spellcheck="false" /><div class="hint">Stored on the payment as <code>biller_reference</code> when you accept. Leave empty to keep the simulator\'s placeholder.</div></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary btn-lg" id="cp-decision-submit"' + (state.busy ? ' disabled' : '') + '>' + icon('send') + (state.busy ? 'Sending…' : 'Send decision to PayLink') + '</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-cp-action="clear-request">Clear selection</button></div></form>' +
        '<div class="hint">Requires the local UI server (<code>npm run ui</code>) and <code>BILLER_CALLBACK_HMAC_SECRET</code> in the repo <code>.env</code>. The secret is read server-side by <code>ui/serve.js</code> and never sent to the browser.</div>';
    }
    html += '</div></section>';
    return html;
  }

  function renderResultPanel() {
    var resultHtml;
    if (state.busy) {
      resultHtml = '<div class="result-card info"><div class="loading-block"><span class="spinner"></span>Sending the signed callback to <code>POST /callbacks/topupnet</code>…</div></div>';
    } else if (state.error) {
      resultHtml = errorBanner(state.error, 'Simulator request failed');
    } else if (state.result) {
      var r = state.result;
      var b = r.body && typeof r.body === 'object' ? r.body : {};
      var httpOk = r.status >= 200 && r.status < 300;
      var applied = httpOk && b.ok === true && b.deduped !== true;
      var deduped = httpOk && b.ok === true && b.deduped === true;
      var expected = r.action === 'CONFIRM' ? 'COMPLETED' : 'REFUNDED';
      var cardCls = applied ? 'success' : deduped ? 'warn' : 'danger';
      var icoName = applied ? 'check' : deduped ? 'info' : 'alert';
      var heading = applied ? 'Decision delivered to PayLink' : deduped ? 'Callback accepted but deduplicated' : 'Callback rejected by PayLink';
      var explain = applied
        ? (r.action === 'CONFIRM'
          ? 'The company accepted this bill. An UNKNOWN payment moves to COMPLETED and the held funds are captured.'
          : 'The company declined this bill. An UNKNOWN payment moves to FAILED then REFUNDED and the held funds are released back to the customer\'s available balance.')
        : deduped
          ? 'The API answered ok: true with deduped: true — the payment was already final, a callback for this reference was already recorded, or the outcome conflicted with the final state (a discrepancy may have been logged). Nothing was changed.'
          : 'The API did not accept the callback. See the response body below.';
      resultHtml = '<div class="result-card ' + cardCls + '">' +
        '<div class="result-head"><div class="result-title">' + icon(icoName) + ' ' + esc(heading) + ' <span class="badge badge-outline badge-sm">HTTP ' + esc(r.status) + '</span>' + (applied ? ' ' + statusBadge(expected) : '') + '</div></div>' +
        '<div class="hint">' + esc(explain) + '</div>' +
        '<div class="meta-grid">' +
        kv('Payment reference', r.paymentRef, true) +
        kv('Callback status sent', r.sent && r.sent.status, true) +
        kv('Expected payment state', applied ? expected : 'unchanged') +
        kv('When', fmtDateTime(r.at)) +
        '</div>' +
        '<details class="disclosure" style="margin-top:8px"><summary>Raw API response</summary><div class="disclosure-body"><pre class="code-block">' + esc(pretty(r.body)) + '</pre></div></details>' +
        (applied ? '<div class="form-actions" style="margin-top:10px"><a class="btn btn-secondary btn-sm" href="./index.html#/timeline">' + icon('clock') + 'Open PayLink Timeline →</a></div>' : '') +
        '</div>';
    } else {
      resultHtml = '<div class="locked-note">' + icon('info') + '<div><strong>No decision sent yet</strong>Select one of this company\'s requests, choose accept or decline, then send. The callback result from the API appears here.</div></div>';
    }
    return '<section class="panel" id="cp-result-panel"><div class="panel-head"><div><div class="panel-title"><span class="step-num">2</span>Callback result</div>' +
      '<div class="panel-sub">Shown exactly as returned by <code>POST /callbacks/topupnet</code>, with the HTTP status.</div></div></div>' +
      '<div class="panel-body"><div class="stack">' + resultHtml + '</div></div></section>';
  }

  function renderFlowPanel() {
    return '<section class="panel"><div class="panel-head"><div><div class="panel-title">' + icon('info') + 'How the real flow works</div></div></div>' +
      '<div class="panel-body"><div class="stack-sm small">' +
      '<div>1. The customer pays; an async biller (TOPUPNET) answers <code>PENDING</code>, so <code>POST /payments</code> returns <code>202 UNKNOWN</code> and the funds are held.</div>' +
      '<div>2. While that payment is <code>SENT_TO_BILLER</code> or <code>UNKNOWN</code>, the API blocks a second payment for the same biller + subscriber (<code>409 Same bill already has a payment in progress</code>). A new <code>Idempotency-Key</code> does not bypass this.</div>' +
      '<div>3. The company\'s system later decides and calls the webhook <code>POST /callbacks/topupnet</code> with <code>X-Signature</code> = hex HMAC-SHA256 of the raw JSON body. PayLink verifies the signature and applies the transition, ledger, audit and notification in one transaction, deduping repeats.</div>' +
      '<div>4. Alternatives in the API: the requery worker (1 / 5 / 15 min status checks) and settlement import (ADMIN / FINANCE_ANALYST) can also resolve <code>UNKNOWN</code>.</div>' +
      '<div>5. This page only simulates step 3 for the demo; it is separate from the PayLink UI and does nothing in production.</div>' +
      '</div></div></section>';
  }

  function renderWorkspace(company, reqs, selectedReq) {
    var selectedRef = selectedReq ? selectedReq.paymentRef : null;
    return '<div class="grid grid-pay">' +
      '<div class="stack">' + renderRequestsPanel(company, reqs, selectedRef) + renderFlowPanel() + '</div>' +
      '<div class="stack">' + renderDecisionPanel(company, selectedReq) + renderResultPanel() + '</div>' +
      '</div>';
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function render() {
    var root = document.getElementById('company-app');
    if (!root) return;
    var companies = state.companies || [];
    var selected = selectedCompany();
    if (state.selected && !selected) state.selected = null;

    var allRecent = recentPayments();
    function reqsFor(code) {
      var c = up(code);
      return allRecent.filter(function (p) { return up(p.billerCode) === c; });
    }

    var selectedReqs = selected ? reqsFor(selected.code) : [];
    var selectedReq = null;
    if (selected && state.selectedRef) {
      selectedReq = selectedReqs.filter(function (p) { return p.paymentRef === state.selectedRef; })[0] || null;
      if (!selectedReq) state.selectedRef = null;
    }

    // Sidebar
    var navCompanies = companies.length
      ? companies.map(function (c) { return companyNavBtn(c, !!selected && c.code === selected.code, reqsFor(c.code)); }).join('')
      : '<div class="company-nav-empty">No companies yet</div>';
    var sidebar =
      '<aside class="sidebar">' +
      '  <div class="brand"><span class="brand-mark">' + icon('bolt') + '</span><span class="brand-text"><strong>PayLink</strong><span>Company Portal · demo</span></span></div>' +
      '  <nav class="nav company-nav" aria-label="Companies">' +
      '    <div class="nav-group"><div class="nav-section-label">Companies you work with</div>' + navCompanies +
      '      <button type="button" class="nav-link company-add-link" data-cp-action="open-add">' + icon('plus') + '<span>Add company</span></button>' +
      '    </div>' +
      '    <div class="nav-group"><div class="nav-section-label">Catalog</div>' +
      '      <button type="button" class="nav-link company-sync-link" data-cp-action="sync"' + (state.catalogBusy ? ' disabled' : '') + '>' + icon('refresh') + '<span>' + (state.catalogBusy ? 'Syncing…' : 'Sync from biller catalog') + '</span></button>' +
      '    </div>' +
      '  </nav>' +
      '  <div class="sidebar-footer">' +
      '    <div class="small" style="font-size:11.5px">API <code>' + esc(apiBase()) + '</code></div>' +
      '    <a href="./index.html">← Back to PayLink</a>' +
      '  </div>' +
      '</aside>';

    var title = selected ? selected.name + ' — Requests' : 'Company Portal';
    var sub = state.loading
      ? 'Loading companies…'
      : selected
        ? 'Working as ' + selected.name + ' · only requests for biller code ' + selected.code + ' are shown'
        : 'Choose the company you work for to see its requests';

    var topbar =
      '<header class="topbar">' +
      '  <div class="topbar-title"><h1 id="cp-title">' + esc(title) + '</h1><p id="cp-sub">' + esc(sub) + '</p></div>' +
      '  <div class="topbar-right">' +
      '    <span class="api-pill" title="API base URL"><span class="health-dot ok"></span><code>' + esc(apiBase()) + '</code></span>' +
      '    <a class="btn btn-secondary btn-sm" href="./index.html">← Back to PayLink</a>' +
      '  </div>' +
      '</header>';

    var viewHtml;
    if (state.loading) {
      viewHtml = '<section class="panel"><div class="panel-body">' + loadingBlock('Loading companies…') + '</div></section>';
    } else {
      var banners = '';
      if (state.companyNotice) banners += bannerHtml(state.companyNotice.kind, state.companyNotice.title, state.companyNotice.message);
      if (state.catalogNotice) banners += bannerHtml(state.catalogNotice.kind, state.catalogNotice.title, state.catalogNotice.message);
      var addHtml = state.add.open ? renderAddPanel() : '';
      var bodyHtml = selected
        ? renderWorkspace(selected, selectedReqs, selectedReq)
        : renderChooser(companies, reqsFor);
      viewHtml = demoBanner(selected) + banners + addHtml + bodyHtml;
    }

    root.innerHTML = '<div class="shell">' + sidebar + '<div class="main">' + topbar +
      '<main class="content"><div class="view" id="cp-view">' + viewHtml + '</div></main></div></div>';

    bind(root);

    if (state.scrollToDecision) {
      state.scrollToDecision = false;
      var dec = document.getElementById('cp-decision');
      if (dec && dec.scrollIntoView) { try { dec.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* ignore */ } }
    }
  }

  // ---------------------------------------------------------------------------
  // Event binding (after each render)
  // ---------------------------------------------------------------------------
  function bind(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-cp-action]'), function (el) {
      el.addEventListener('click', function () {
        var action = el.getAttribute('data-cp-action');
        if (action === 'select-company') selectCompany(el.getAttribute('data-code'));
        else if (action === 'open-add') openAdd();
        else if (action === 'cancel-add') closeAdd();
        else if (action === 'sync') syncCatalog();
        else if (action === 'pick-request') pickRequest(el.getAttribute('data-ref'));
        else if (action === 'clear-request') clearRequest();
      });
    });

    var addForm = document.getElementById('cp-add-form');
    if (addForm) {
      addForm.addEventListener('submit', function (ev) { ev.preventDefault(); addCompany(); });
      var nameInput = document.getElementById('cp-add-name');
      var codeInput = document.getElementById('cp-add-code');
      if (nameInput) nameInput.addEventListener('input', function () { state.add.name = nameInput.value; });
      if (codeInput) codeInput.addEventListener('input', function () {
        state.add.code = codeInput.value;
        // Helpful default: fill the name from the biller catalog when it is still empty.
        var match = (state.catalog || []).filter(function (b) { return b.code === up(codeInput.value.trim()); })[0];
        if (match && !String(state.add.name || '').trim() && nameInput) {
          state.add.name = match.name;
          nameInput.value = match.name;
        }
      });
    }

    var decForm = document.getElementById('cp-decision-form');
    if (decForm) {
      decForm.addEventListener('submit', function (ev) { ev.preventDefault(); sendDecision(); });
      var bref = document.getElementById('cp-bref');
      if (bref) bref.addEventListener('input', function () { state.billerReference = bref.value; });
      Array.prototype.forEach.call(document.querySelectorAll('input[name="cp-decision"]'), function (radio) {
        radio.addEventListener('change', function () {
          state.action = radio.value === 'DECLINE' ? 'DECLINE' : 'CONFIRM';
          var wrap = document.getElementById('cp-decision-choice');
          if (wrap) {
            Array.prototype.forEach.call(wrap.querySelectorAll('.role-option'), function (l) {
              var inp = l.querySelector('input');
              l.classList.toggle('active', !!inp && inp.checked);
            });
          }
        });
      });
    }

    if (state.focusId) {
      var f = document.getElementById(state.focusId);
      state.focusId = null;
      if (f && f.focus) { try { f.focus(); } catch (e) { /* ignore */ } }
    }
  }

  // ---------------------------------------------------------------------------
  // Actions: companies
  // ---------------------------------------------------------------------------
  function selectCompany(code) {
    var c = (state.companies || []).filter(function (x) { return x.code === code; })[0];
    if (!c) return;
    state.selected = c.code;
    persistSelected();
    state.selectedRef = null;
    state.action = 'CONFIRM';
    state.billerReference = '';
    state.result = null;
    state.error = null;
    state.busy = false;
    state.companyNotice = null;
    state.catalogNotice = null;
    state.add.open = false;
    state.add.error = null;
    state.scrollToDecision = false;
    render();
  }

  function openAdd() {
    state.add.open = true;
    state.add.error = null;
    state.focusId = 'cp-add-name';
    render();
  }

  function closeAdd() {
    state.add.open = false;
    state.add.error = null;
    state.add.name = '';
    state.add.code = '';
    render();
  }

  function addCompany() {
    var name = String(state.add.name || '').trim();
    var code = up(String(state.add.code || '').trim());
    state.add.error = null;
    if (!name) {
      state.add.error = 'Enter the company name.';
      state.focusId = 'cp-add-name';
      render();
      return;
    }
    if (name.length > 80) {
      state.add.error = 'Company name must be at most 80 characters.';
      state.focusId = 'cp-add-name';
      render();
      return;
    }
    if (!code) {
      state.add.error = 'Enter the biller code PayLink uses for this company (for example TOPUPNET).';
      state.focusId = 'cp-add-code';
      render();
      return;
    }
    if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code)) {
      state.add.error = 'Biller code must be 2–32 characters using letters, digits, underscore or hyphen (for example TOPUPNET).';
      state.focusId = 'cp-add-code';
      render();
      return;
    }
    if ((state.companies || []).some(function (c) { return c.code === code; })) {
      state.add.error = 'A company with biller code ' + code + ' already exists — choose it from the list instead.';
      state.focusId = 'cp-add-code';
      render();
      return;
    }
    if ((state.companies || []).some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) {
      state.add.error = 'A company named "' + name + '" already exists. Use a different name or pick it from the list.';
      state.focusId = 'cp-add-name';
      render();
      return;
    }

    state.companies.push({ code: code, name: name, custom: true });
    saveCompanies();
    state.selected = code;
    persistSelected();
    state.selectedRef = null;
    state.action = 'CONFIRM';
    state.billerReference = '';
    state.result = null;
    state.error = null;
    state.busy = false;
    state.add.open = false;
    state.add.name = '';
    state.add.code = '';
    state.add.error = null;
    state.catalogNotice = null;
    state.companyNotice = {
      kind: 'success',
      title: 'Company added',
      message: 'You are now working as ' + name + ' (biller code ' + code + '). Only requests whose biller code is ' + code + ' appear in this company\'s list.',
    };
    state.scrollToDecision = false;
    render();
  }

  function syncCatalog() {
    if (state.catalogBusy) return;
    state.catalogBusy = true;
    state.catalogNotice = null;
    render();
    fetchCatalog().then(function (list) {
      state.catalog = list;
      state.catalogBusy = false;
      var added = [];
      list.forEach(function (b) {
        if (!(state.companies || []).some(function (c) { return c.code === b.code; })) {
          state.companies.push({ code: b.code, name: b.name, custom: false });
          added.push(b);
        }
      });
      if (added.length) saveCompanies();
      state.catalogNotice = added.length
        ? { kind: 'success', title: 'Biller catalog synced', message: 'Added ' + added.length + ' compan' + (added.length === 1 ? 'y' : 'ies') + ' from GET /catalog/billers: ' + added.map(function (b) { return b.name + ' (' + b.code + ')'; }).join(', ') + '. Choose a company to see its requests.' }
        : { kind: 'info', title: 'Biller catalog is up to date', message: 'No new billers were returned by GET /catalog/billers — every catalog biller is already in your companies list.' };
      render();
    }).catch(function (err) {
      state.catalogBusy = false;
      state.catalogNotice = {
        kind: 'error',
        title: 'Could not sync from the biller catalog',
        message: (err && err.message ? err.message : String(err)) + ' — check that the PayLink API is running at ' + apiBase() + ', then try again.',
      };
      render();
    });
  }

  // ---------------------------------------------------------------------------
  // Actions: requests & decision
  // ---------------------------------------------------------------------------
  function pickRequest(ref) {
    if (!ref) return;
    var company = selectedCompany();
    if (!company) return;
    var req = requestsFor(company.code).filter(function (p) { return p.paymentRef === ref; })[0];
    state.error = null;
    if (!req) {
      state.error = { status: 0, data: { code: 'NOT_THIS_COMPANY', message: 'That request does not belong to ' + company.name + ' (biller code ' + company.code + '), so it cannot be reviewed here.' } };
      render();
      return;
    }
    state.selectedRef = ref;
    state.action = 'CONFIRM';
    state.billerReference = '';
    state.result = null;
    state.error = null;
    state.companyNotice = null;
    state.scrollToDecision = true;
    render();
  }

  function clearRequest() {
    state.selectedRef = null;
    state.action = 'CONFIRM';
    state.billerReference = '';
    state.result = null;
    state.error = null;
    render();
  }

  function sendDecision() {
    if (state.busy) return;
    var company = selectedCompany();
    if (!company) return;
    var req = requestsFor(company.code).filter(function (p) { return p.paymentRef === state.selectedRef; })[0];
    state.error = null;
    if (!req) {
      state.error = { status: 0, data: { code: 'NOT_THIS_COMPANY', message: 'Select a request that belongs to ' + company.name + ' (biller code ' + company.code + ') first.' } };
      render();
      return;
    }
    if (isFinal(req.status)) {
      state.error = { status: 0, data: { code: 'ALREADY_FINAL', message: 'This request is already ' + (STATE_LABELS_U[up(req.status)] || req.status) + ' — there is nothing left to accept or decline.' } };
      render();
      return;
    }
    var action = state.action === 'DECLINE' ? 'DECLINE' : 'CONFIRM';
    var payload = { apiBase: apiBase(), paymentRef: req.paymentRef, action: action, billerReference: String(state.billerReference || '').trim() };
    state.busy = true;
    state.result = null;
    state.error = null;
    render();
    fetch('/__sim/callback', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload),
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { res: res, data: data, text: text };
      });
    }).then(function (r) {
      state.busy = false;
      if (!r.data || typeof r.data !== 'object') {
        state.error = { status: r.res.status, data: { code: 'SIM_UNAVAILABLE', message: 'The local simulator endpoint /__sim/callback is not available (HTTP ' + r.res.status + '). Restart the UI with `npm run ui` so the updated ui/serve.js is running, then try again.' } };
        render();
        return;
      }
      if (!r.res.ok || r.data.ok !== true) {
        // API error envelope or proxy error — shown verbatim.
        var d = r.data && r.data.body && typeof r.data.body === 'object' ? r.data.body : null;
        var status = (r.data && r.data.status) || r.res.status;
        state.error = {
          status: status,
          data: d && d.message ? d : { code: 'SIM_CALLBACK_FAILED', message: (r.data && r.data.error) || ('The API rejected the callback with HTTP ' + status) },
        };
        render();
        return;
      }
      state.result = { status: r.data.status, body: r.data.body, action: payload.action, paymentRef: payload.paymentRef, sent: r.data.sent, at: new Date().toISOString() };
      var b = r.data.body || {};
      if (b.ok === true && b.deduped !== true) applyStatusToLocal(payload.paymentRef, payload.action === 'CONFIRM' ? 'COMPLETED' : 'REFUNDED');
      render();
    }).catch(function (err) {
      state.busy = false;
      state.error = { networkError: 'Could not reach the local simulator endpoint /__sim/callback (' + (err && err.message ? err.message : String(err)) + '). Restart the UI with `npm run ui` so the updated ui/serve.js is running.' };
      render();
    });
  }

  // ---------------------------------------------------------------------------
  // Deep link from Pay Bill: company.html?ref=<paymentRef>
  // Picks the company that owns that request (only if it is in this browser's list).
  // ---------------------------------------------------------------------------
  function handleIncomingRef(ref) {
    var req = recentPayments().filter(function (p) { return p.paymentRef === ref; })[0];
    if (!req) {
      state.companyNotice = {
        kind: 'warning',
        title: 'Payment reference not found in this browser',
        message: 'The link included payment reference ' + ref + ', but no request with that reference is stored in this browser. Open the Company Portal from the browser you paid in, or pick a request from the list.',
      };
      return;
    }
    var code = up(req.billerCode);
    if (!code) {
      state.companyNotice = {
        kind: 'warning',
        title: 'Request has no biller code',
        message: 'The request ' + req.paymentRef + ' saved in this browser has no biller code, so it cannot be matched to a company. Only requests with a biller code appear in the Company Portal.',
      };
      return;
    }
    var company = (state.companies || []).filter(function (c) { return c.code === code; })[0];
    if (company) {
      state.selected = company.code;
      persistSelected();
      state.selectedRef = req.paymentRef;
      state.action = 'CONFIRM';
      state.billerReference = '';
      state.result = null;
      state.error = null;
      state.busy = false;
      state.companyNotice = {
        kind: 'info',
        title: 'Request selected for ' + company.name,
        message: 'Only ' + company.name + '\'s requests (biller code ' + code + ') are shown. ' + req.paymentRef + ' is ready for a decision.',
      };
      return;
    }
    // No company registered for this biller code yet — open the add form prefilled.
    state.add.open = true;
    state.add.error = null;
    state.add.code = code;
    var catMatch = (state.catalog || []).filter(function (b) { return b.code === code; })[0];
    state.add.name = String(req.billerName || '') || (catMatch && catMatch.name) || code;
    state.companyNotice = {
      kind: 'warning',
      title: 'No company registered for biller code ' + code,
      message: 'The request ' + req.paymentRef + ' belongs to biller code ' + code + ', but no company with that code is in your list yet. Add it below to handle this request.',
    };
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function finishInit(wantRef) {
    if (wantRef) handleIncomingRef(wantRef);
    render();
    if (wantRef) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch (e) { /* ignore */ }
    }
  }

  function init() {
    var stored = loadCompanies();
    var storedSelected = null;
    try { storedSelected = window.localStorage.getItem(STORAGE.selected) || null; } catch (e) { storedSelected = null; }
    var wantRef = null;
    try { wantRef = new URLSearchParams(window.location.search).get('ref'); } catch (e) { wantRef = null; }
    wantRef = wantRef ? String(wantRef).trim() : null;

    // Catalog is fetched for suggestions; on first ever visit it also seeds the company list.
    var catalogPromise = fetchCatalog();
    catalogPromise.then(function (list) {
      state.catalog = list;
      refreshDatalistDom();
    }).catch(function () { /* suggestions are optional; the add form still accepts a typed code */ });

    if (stored === null) {
      state.loading = true;
      render();
      catalogPromise.then(function (list) {
        var companies = catalogCompanies(list);
        if (!companies.length) companies = [Object.assign({}, FALLBACK_COMPANY)];
        return companies;
      }).catch(function () {
        return [Object.assign({}, FALLBACK_COMPANY)];
      }).then(function (companies) {
        state.companies = companies;
        saveCompanies();
        state.loading = false;
        state.selected = companies.some(function (c) { return c.code === storedSelected; }) ? storedSelected : null;
        finishInit(wantRef);
      });
    } else {
      state.companies = stored;
      state.loading = false;
      state.selected = stored.some(function (c) { return c.code === storedSelected; }) ? storedSelected : null;
      finishInit(wantRef);
    }

    // Keep the list fresh if another tab (e.g. the PayLink UI) adds or resolves a payment.
    window.addEventListener('storage', function (ev) {
      if (!ev || ev.key === null || ev.key === STORAGE.recentPayments || ev.key === STORAGE.lastPayment || ev.key === STORAGE.companies || ev.key === STORAGE.selected) {
        if (!state.busy) render();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
