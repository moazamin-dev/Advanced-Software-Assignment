(() => {
  const $ = (id) => document.getElementById(id);
  const state = { token: localStorage.getItem('pl_token') || '', mobile: localStorage.getItem('pl_mobile') || '', quote: null, mode: 'login', busy: false };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (v) => {
    if (v == null || v === '') return '0.00';
    const n = Number(v); return Number.isFinite(n) ? n.toFixed(2) : String(v);
  };
  const showMsg = (text, kind='info') => { $('msg').innerHTML = text ? `<div class="msg ${kind}">${esc(text)}</div>` : ''; };
  const log = (action, detail, status='info') => {
    const body = $('log');
    if (body.children.length === 1 && body.children[0].children.length === 1) body.innerHTML = '';
    const pill = status === 'ok' ? 'ok' : status === 'err' ? 'err' : 'info';
    body.insertAdjacentHTML('afterbegin', `<tr><td class="n">${new Date().toLocaleTimeString()}</td><td>${esc(action)}</td><td>${esc(detail)}</td><td><span class="pill ${pill}">${esc(status)}</span></td></tr>`);
  };
  const setBusy = (btn, on, label) => { if (!btn) return; btn.disabled = on; if (label) btn.dataset.label = btn.dataset.label || btn.textContent; btn.textContent = on ? 'Please wait...' : (btn.dataset.label || label); };

  async function api(path, opts={}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers||{}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(path, { ...opts, headers });
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const m = (data && (data.message || data.error || data.detail)) || (typeof data === 'string' && data) || `Request failed (${res.status})`;
      const err = new Error(Array.isArray(m) ? m.join(', ') : m); err.status = res.status; err.data = data; throw err;
    }
    return data;
  }

  function setAuth(token, mobile) {
    state.token = token || ''; state.mobile = mobile || '';
    if (state.token) { localStorage.setItem('pl_token', state.token); localStorage.setItem('pl_mobile', state.mobile); }
    else { localStorage.removeItem('pl_token'); localStorage.removeItem('pl_mobile'); }
    const on = !!state.token;
    $('whoTop').textContent = state.mobile || '';
    $('avatar').textContent = (state.mobile || 'U').slice(-2).toUpperCase();
    $('userBadge').classList.toggle('hidden', !on);
    $('logoutBtn').classList.toggle('hidden', !on);
    $('authChip').textContent = on ? 'signed in' : 'signed out';
    $('authChip').className = 'chip ' + (on ? 'chip-green' : '');
    $('accountState').textContent = on ? 'Signed in' : 'Guest';
    $('accountFoot').textContent = on ? state.mobile : 'Create an account or sign in';
    $('balanceFoot').textContent = on ? 'Ready for payments' : 'Sign in to load your wallet';
  }

  function switchView(name) {
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    const el = $('view-' + name); if (el) el.classList.remove('hidden');
    document.querySelectorAll('.slink[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
    const titles = {dashboard:'Dashboard', pay:'Pay a bill', wallet:'Wallet', activity:'Activity'};
    $('pageTitle').textContent = titles[name] || 'PayLink';
  }

  function syncService() {
    const opt = $('biller').selectedOptions[0];
    const svc = opt?.dataset?.service;
    if (svc) $('serviceCode').value = svc;
    else if (!$('serviceCode').value) $('serviceCode').value = 'ELECTRICITY';
    const code = ($('biller').value || '').toUpperCase();
    $('amountWrap').style.display = (code.includes('TOPUP') || code.includes('NET')) ? 'block' : 'block'; // keep visible; harmless
  }

  async function loadApiStatus() {
    try { const h = await api('/health'); $('apiStatus').textContent = h?.status === 'ok' ? 'online' : 'issue'; $('apiStatus').className = 'status-pill ' + (h?.status==='ok'?'ok':'bad'); }
    catch { $('apiStatus').textContent = 'offline'; $('apiStatus').className = 'status-pill bad'; }
  }

  async function loadBillers() {
    try {
      const data = await api('/billers');
      const list = Array.isArray(data) ? data : (data?.billers || data?.data || []);
      if (!list.length) throw new Error('no billers');
      $('biller').innerHTML = list.map(b => {
        const code = b.code || b.billerCode || b.id || '';
        const name = b.name || code;
        const svc = (b.services && b.services[0] && (b.services[0].code || b.services[0].serviceCode)) || b.defaultServiceCode || (code.includes('TOPUP') ? 'MOBILE_TOPUP' : 'ELECTRICITY');
        return `<option value="${esc(code)}" data-service="${esc(svc)}">${esc(name)} (${esc(code)})</option>`;
      }).join('');
      $('billerTiles').innerHTML = list.slice(0,4).map(b => {
        const code = b.code || b.billerCode || b.id || '';
        const name = b.name || code;
        return `<div class="biller-tile" data-code="${esc(code)}"><div class="bname">${esc(name)}</div><div class="bcode">${esc(code)}</div></div>`;
      }).join('');
      $('billerTiles').querySelectorAll('.biller-tile').forEach(t => t.addEventListener('click', () => {
        $('biller').value = t.dataset.code; syncService();
        $('billerTiles').querySelectorAll('.biller-tile').forEach(x=>x.classList.toggle('pick', x===t));
        switchView('pay');
      }));
      syncService();
      log('Billers loaded', `${list.length} biller(s) available`, 'ok');
    } catch (e) {
      const fallback = [['ELECTROCO','ElectroCo','ELECTRICITY'],['AQUACO','AquaCo','WATER'],['TOPUPNET','TopUpNet','MOBILE_TOPUP'],['NETCO','NetCo','INTERNET']];
      $('biller').innerHTML = fallback.map(([c,n,s])=>`<option value="${c}" data-service="${s}">${n} (${c})</option>`).join('');
      $('billerTiles').innerHTML = fallback.map(([c,n])=>`<div class="biller-tile" data-code="${c}"><div class="bname">${n}</div><div class="bcode">${c}</div></div>`).join('');
      $('billerTiles').querySelectorAll('.biller-tile').forEach(t => t.addEventListener('click', () => { $('biller').value=t.dataset.code; syncService(); switchView('pay'); }));
      syncService();
      log('Billers', 'Using default biller list (sign in may be required)', 'info');
    }
  }

  async function refreshWallet() {
    if (!state.token) { $('balance').textContent='0.00'; $('balance2').textContent='0.00'; return; }
    try {
      const b = await api('/wallets/me');
      const avail = b.available ?? b.availableBalance ?? b.balance ?? b.wallet?.availableBalance ?? 0;
      $('balance').textContent = money(avail);
      $('balance2').textContent = money(avail);
      log('Wallet refreshed', `Available ${money(avail)} EGP`, 'ok');
    } catch (e) {
      if (e.status === 401) { doLogout(false); showMsg('Session expired. Please sign in again.', 'warn'); }
      else { log('Wallet error', e.message, 'err'); }
    }
  }

  async function loadHistory() {
    if (!state.token) return showMsg('Sign in to see wallet history.', 'warn');
    const btn = $('historyBtn'); setBusy(btn,true);
    try {
      const h = await api('/wallets/me/history?limit=8');
      const items = h.data || h.items || h.history || [];
      if (!items.length) { $('historyBox').innerHTML = '<div class="mu">No wallet activity yet.</div>'; return; }
      $('historyBox').innerHTML = items.map(i => {
        const amt = i.amount?.value ?? i.amount ?? '0.00';
        const type = i.type || i.entryType || 'Entry';
        const dir = (i.direction || '').toUpperCase();
        const sign = dir === 'CREDIT' ? '+' : dir === 'DEBIT' ? '-' : '';
        const cls = dir === 'CREDIT' ? 'plus' : dir === 'DEBIT' ? 'minus' : '';
        const when = i.createdAt ? new Date(i.createdAt).toLocaleString() : '';
        return `<div class="hitem"><div class="hleft"><div class="ht">${esc(type)}</div><div class="hd">${esc(i.reference || '')} ${esc(when)}</div></div><div class="hamt ${cls} n">${sign}${esc(String(amt))} EGP</div></div>`;
      }).join('');
      log('History loaded', `${items.length} item(s)`, 'ok');
    } catch (e) { showMsg(e.message, 'warn'); log('History error', e.message, 'err'); }
    finally { setBusy(btn,false,'Load'); }
  }

  async function doAuth() {
    const btn = $('authBtn'); setBusy(btn,true);
    try {
      const mobile = $('mobile').value.trim();
      const password = $('password').value;
      if (!mobile || !password) throw new Error('Mobile number and password are required.');
      let r;
      if (state.mode === 'register') {
        const fullName = $('fullName').value.trim() || 'PayLink User';
        r = await api('/auth/register', { method:'POST', body: JSON.stringify({ mobile, password, fullName }) });
        log('Account created', mobile, 'ok');
      } else {
        r = await api('/auth/login', { method:'POST', body: JSON.stringify({ mobile, password }) });
        log('Signed in', mobile, 'ok');
      }
      const token = r.accessToken || r.token || r.jwt || '';
      if (!token) throw new Error('Login succeeded but no access token was returned.');
      setAuth(token, mobile);
      showMsg(state.mode === 'register' ? 'Account created. You are signed in.' : 'Welcome back! You are signed in.', 'ok');
      await Promise.all([refreshWallet(), loadBillers()]);
      switchView('dashboard');
    } catch (e) { showMsg(e.message, 'warn'); log('Auth error', e.message, 'err'); }
    finally { setBusy(btn,false, state.mode === 'register' ? 'Create account' : 'Login'); }
  }

  function doLogout(notify=true) {
    setAuth('', ''); state.quote = null;
    $('balance').textContent='0.00'; $('balance2').textContent='0.00';
    $('historyBox').innerHTML = '<div class="mu">Sign in and load your history.</div>';
    resetQuote();
    if (notify) { showMsg('You have been signed out.', 'info'); log('Signed out', 'Session cleared', 'info'); }
  }

  function resetQuote() {
    state.quote = null;
    $('receiptChip').textContent = 'no quote'; $('receiptChip').className = 'chip';
    $('quoteBox').innerHTML = `<div class="empty"><div class="empty-icon">₪</div><div class="empty-title">No quote yet</div><div class="mu">Choose a biller and press “Get amount”.</div></div>`;
  }

  async function getQuote() {
    if (!state.token) return showMsg('Please sign in first.', 'warn');
    const btn = $('quoteBtn'); setBusy(btn,true);
    try {
      const billerCode = $('biller').value;
      const serviceCode = $('serviceCode').value.trim() || 'ELECTRICITY';
      const subscriberIdentifier = $('subscriber').value.trim();
      if (!subscriberIdentifier) throw new Error('Enter the biller account / mobile number.');
      const body = { billerCode, serviceCode, subscriberIdentifier };
      const amt = $('requestedAmount').value.trim();
      if (amt) body.requestedAmount = amt;
      const q = await api('/quotes', { method:'POST', body: JSON.stringify(body) });
      state.quote = q;
      const amount = q.amountDue ?? q.amount ?? q.billAmount ?? q.totalAmount ?? q.requestedAmount ?? amt ?? '0.00';
      const total = q.total ?? q.totalAmount ?? q.amountDue ?? amount;
      const fee = q.fee ?? q.serviceFee ?? q.fees ?? '0.00';
      $('receiptChip').textContent = 'quote ready'; $('receiptChip').className = 'chip chip-green';
      $('quoteBox').innerHTML = `
        <div class="kv"><span class="k">Biller</span><span class="v">${esc(billerCode)}</span></div>
        <div class="kv"><span class="k">Service</span><span class="v">${esc(serviceCode)}</span></div>
        <div class="kv"><span class="k">Account</span><span class="v n">${esc(subscriberIdentifier)}</span></div>
        <div class="kv"><span class="k">Amount</span><span class="v n">${esc(money(amount))} EGP</span></div>
        <div class="kv"><span class="k">Fee</span><span class="v n">${esc(money(fee))} EGP</span></div>
        <div class="kv"><span class="k">Total</span><span class="v total n">${esc(money(total))} EGP</span></div>
        <div class="kv"><span class="k">Quote ID</span><span class="v n">${esc(q.quoteId || q.id || '')}</span></div>
        <div style="margin-top:14px"><span class="pill info">Ready to pay</span> <span class="mu">Review and press Pay now.</span></div>`;
      showMsg('Quote ready. Review the amount and press Pay now.', 'ok');
      log('Quote created', `${billerCode} / ${serviceCode} total ${money(total)} EGP`, 'ok');
    } catch (e) { showMsg(e.message, 'warn'); log('Quote failed', e.message, 'err'); }
    finally { setBusy(btn,false,'Get amount'); }
  }

  async function payNow() {
    if (!state.token) return showMsg('Please sign in first.', 'warn');
    const quoteId = state.quote?.quoteId || state.quote?.id;
    if (!quoteId) return showMsg('Get a quote first, then pay.', 'warn');
    const btn = $('payBtn'); setBusy(btn,true);
    try {
      const p = await api('/payments', {
        method:'POST',
        headers: { 'Idempotency-Key': 'pay-' + Date.now() + '-' + Math.random().toString(16).slice(2) },
        body: JSON.stringify({ quoteId: String(quoteId) })
      });
      const status = String(p.status || p.paymentStatus || p.state || 'COMPLETED').toUpperCase();
      const ref = p.paymentRef || p.reference || p.id || p.paymentId || quoteId;
      const ok = /COMPLETED|SUCCESS|PAID|CONFIRMED|ACCEPTED/.test(status);
      const pending = /PENDING|UNKNOWN|PROCESSING/.test(status);
      $('receiptChip').textContent = status.toLowerCase(); $('receiptChip').className = 'chip ' + (ok ? 'chip-green' : pending ? '' : '');
      $('quoteBox').innerHTML = `
        <div style="margin-bottom:12px"><span class="pill ${ok?'ok':pending?'info':'err'}">${esc(status)}</span></div>
        <div class="kv"><span class="k">Payment reference</span><span class="v n">${esc(String(ref))}</span></div>
        <div class="kv"><span class="k">Biller</span><span class="v">${esc($('biller').value)}</span></div>
        <div class="kv"><span class="k">Amount</span><span class="v n">${esc(money(state.quote.total ?? state.quote.amountDue ?? state.quote.amount ?? '0.00'))} EGP</span></div>
        <div class="kv"><span class="k">Result</span><span class="v ${ok?'good':pending?'':'bad'}">${ok ? 'Biller accepted immediately' : pending ? 'Sent, waiting for confirmation' : 'Payment failed'}</span></div>`;
      $('lastPayment').textContent = `${status} · ${ref}`;
      showMsg(ok ? 'Payment completed. The biller accepted it immediately.' : (pending ? `Payment submitted. Status: ${status}.` : `Payment failed: ${status}`), ok ? 'ok' : pending ? 'info' : 'warn');
      log('Payment', `${status} (${ref})`, ok ? 'ok' : pending ? 'info' : 'err');
      state.quote = null;
      await refreshWallet();
    } catch (e) { showMsg(e.message, 'warn'); log('Payment failed', e.message, 'err'); }
    finally { setBusy(btn,false,'Pay now'); }
  }

  async function topUp() {
    if (!state.token) return showMsg('Sign in to add funds.', 'warn');
    const btn = $('topupBtn'); setBusy(btn,true);
    try {
      const amount = $('topupAmount').value.trim();
      const pan = $('topupPan').value.trim();
      if (!amount || !pan) throw new Error('Amount and test card number are required.');
      await api('/topups/card', {
        method:'POST',
        headers: { 'Idempotency-Key': 'topup-' + Date.now() + '-' + Math.random().toString(16).slice(2) },
        body: JSON.stringify({ amount, pan })
      });
      showMsg(`Added ${money(amount)} EGP to your wallet.`, 'ok');
      log('Wallet top-up', `+${money(amount)} EGP`, 'ok');
      await refreshWallet();
    } catch (e) { showMsg(e.message, 'warn'); log('Top-up failed', e.message, 'err'); }
    finally { setBusy(btn,false,'Add funds'); }
  }

  function setMode(mode) {
    state.mode = mode;
    $('tabLogin').classList.toggle('on', mode==='login');
    $('tabRegister').classList.toggle('on', mode==='register');
    $('nameWrap').classList.toggle('hidden', mode!=='register');
    $('authBtn').textContent = mode==='register' ? 'Create account' : 'Login';
    $('authHint').textContent = mode==='register' ? 'Password needs 8+ chars with a letter and a number.' : 'Use the mobile number you registered with.';
    $('password').autocomplete = mode==='register' ? 'new-password' : 'current-password';
  }

  // wire up
  document.querySelectorAll('.slink[data-view]').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
  $('goPayBtn').addEventListener('click', () => switchView('pay'));
  $('tabLogin').addEventListener('click', () => setMode('login'));
  $('tabRegister').addEventListener('click', () => setMode('register'));
  $('authBtn').addEventListener('click', doAuth);
  $('logoutBtn').addEventListener('click', () => doLogout(true));
  $('refreshBtn').addEventListener('click', refreshWallet);
  $('historyBtn').addEventListener('click', loadHistory);
  $('quoteBtn').addEventListener('click', getQuote);
  $('payBtn').addEventListener('click', payNow);
  $('topupBtn').addEventListener('click', topUp);
  $('biller').addEventListener('change', () => { $('serviceCode').value=''; syncService(); });
  $('password').addEventListener('keydown', (e) => { if (e.key === 'Enter') doAuth(); });

  // init
  setMode('login');
  setAuth(state.token, state.mobile);
  loadApiStatus();
  loadBillers();
  if (state.token) refreshWallet();
})();
