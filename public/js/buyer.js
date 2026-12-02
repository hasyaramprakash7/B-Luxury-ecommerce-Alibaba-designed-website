/* B Luxury buyer flows: cart steppers, checkout totals, address validation, live chat. No dependencies. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var usd = function (c) { return '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  function csrf() { var i = $('input[name=_csrf]'); return i ? i.value : ''; }
  function toast(msg, kind) {
    if (window.blToast) return window.blToast(msg, kind);
    var box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom));z-index:1000;display:grid;gap:8px'; document.body.appendChild(box); }
    var t = document.createElement('div'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  /* flash messages become toasts */
  $$('[data-flash]').forEach(function (el) { toast(el.textContent.trim(), el.getAttribute('data-flash')); el.remove(); });

  /* prevent double submit + show a loading state (qty forms and the live chat form manage themselves) */
  var locked = new WeakSet();
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || f.tagName !== 'FORM' || e.defaultPrevented) return;
    if (f.classList.contains('b-qty-form') || f.hasAttribute('data-form') || f.hasAttribute('data-confirm')) return;
    if (locked.has(f)) { e.preventDefault(); return; }
    locked.add(f);
    setTimeout(function () {
      var scope = f.hasAttribute('data-checkout') ? document : f;
      $$('button[type=submit],button:not([type])', scope).forEach(function (b) { if (!b.closest('.b-chat-form')) { b.classList.add('is-loading'); b.setAttribute('aria-busy', 'true'); } });
    }, 0);
  });
  window.addEventListener('pageshow', function () {
    $$('.is-loading[aria-busy]').forEach(function (b) { b.classList.remove('is-loading'); b.removeAttribute('aria-busy'); });
    locked = new WeakSet();
  });

  /* localise <time> elements */
  $$('time[datetime]').forEach(function (t) {
    var d = new Date(t.getAttribute('datetime'));
    if (!isNaN(d)) t.textContent = d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  });

  /* confirm dialogs */
  document.addEventListener('submit', function (e) {
    var m = e.target.getAttribute && e.target.getAttribute('data-confirm');
    if (m && !window.confirm(m)) e.preventDefault();
  });

  /* ---------------------------------------------------------------- cart */
  function postForm(url, data) {
    var body = new URLSearchParams(data); body.set('_csrf', csrf());
    return fetch(url, { method: 'POST', body: body, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'fetch', 'Content-Type': 'application/x-www-form-urlencoded' } })
      .then(function (r) { return r.json(); });
  }
  function applyCart(line, data) {
    if (data.removed || !data.item) { var g = line.closest('.b-group'); line.remove(); if (g && !$('[data-line]', g)) g.remove(); if (!$('[data-line]')) location.reload(); return; }
    var it = data.item;
    $('.b-qty-input', line).value = it.qty;
    $('.js-unit', line).textContent = usd(it.unit_price);
    $('.js-line', line).textContent = usd(it.line_total);
    $('.js-issues', line).textContent = (it.issues || []).join(' ');
    $$('.b-tiers li', line).forEach(function (li, i) {
      var t = it.tiers[i], next = it.tiers[i + 1];
      li.classList.toggle('on', !!t && it.qty >= t.min_qty && (!next || it.qty < next.min_qty));
    });
    var grp = line.closest('.b-group');
    if (grp && data.group) {
      $('.js-sub', grp).textContent = usd(data.group.subtotal);
      $('.js-units', grp).textContent = data.group.units;
      var b = $('.js-checkout', grp); b.classList.toggle('disabled', !data.group.ok);
      if (data.group.ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
    }
  }
  var timers = new WeakMap();
  function sendQty(line, qty, delta) {
    var key = line.getAttribute('data-key'), p = { key: key };
    if (delta != null) p.delta = delta; else p.qty = qty;
    line.classList.add('busy');
    postForm('/cart/update', p).then(function (d) { line.classList.remove('busy'); if (d && d.ok) applyCart(line, d); })
      .catch(function () { line.classList.remove('busy'); });
  }
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.b-qty-btn');
    if (!btn) return;
    e.preventDefault();
    var line = btn.closest('[data-line]'), input = $('.b-qty-input', line);
    var delta = Number(btn.value);
    var next = (parseInt(input.value, 10) || 0) + delta;
    if (next < 0) return;
    input.value = next;
    clearTimeout(timers.get(line));
    timers.set(line, setTimeout(function () { sendQty(line, next); }, 350));
  });
  document.addEventListener('change', function (e) {
    if (!e.target.classList || !e.target.classList.contains('b-qty-input')) return;
    var line = e.target.closest('[data-line]');
    var q = parseInt(e.target.value, 10);
    if (isNaN(q) || q < 0) { e.target.value = 1; q = 1; }
    sendQty(line, q);
  });
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.classList && f.classList.contains('b-qty-form')) { e.preventDefault(); var line = f.closest('[data-line]'); sendQty(line, parseInt($('.b-qty-input', f).value, 10) || 0); }
  });
  $$('.b-qty-apply').forEach(function (b) { b.hidden = true; }); /* JS auto-applies */
  $$('.js-checkout.disabled').forEach(function (a) { a.addEventListener('click', function (e) { if (a.classList.contains('disabled')) e.preventDefault(); }); });

  /* ------------------------------------------------------------ checkout */
  var co = $('[data-checkout]');
  if (co) {
    var total = $('[data-total]', co), ship = $('[data-ship]', co), sub = Number(total.getAttribute('data-sub'));
    var newBox = $('[data-newaddr]', co);
    var syncShip = function () {
      var r = $('input[name=shipping_method]:checked', co); if (!r) return;
      var c = Number(r.getAttribute('data-cost')); ship.textContent = usd(c); total.textContent = usd(sub + c);
      $$('[data-total-mirror]').forEach(function (m) { m.textContent = usd(sub + c); });
    };
    var syncAddr = function () { var r = $('input[name=address_id]:checked', co); newBox.hidden = !(r && r.value === 'new'); };
    co.addEventListener('change', function () { syncShip(); syncAddr(); });
    syncShip(); syncAddr();
  }

  /* --------------------------------------------------- address validation */
  function setMsg(el, msg) {
    var host = el.closest('.form-row') || el.parentNode, m = host.querySelector('.field-msg');
    if (!msg) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('span'); m.className = 'field-msg'; m.setAttribute('role', 'alert'); host.appendChild(m); }
    m.textContent = msg;
  }
  function validateForm(form, scope) {
    var ok = true;
    $$('[data-req]', scope || form).forEach(function (el) {
      var msg = '';
      if (!el.value.trim()) msg = 'This field is required.';
      else if (el.hasAttribute('data-phone') && !/^[+0-9()\-\s.]{6,30}$/.test(el.value)) msg = 'Enter a valid phone number.';
      el.classList.toggle('invalid', !!msg);
      el.setAttribute('aria-invalid', msg ? 'true' : 'false');
      setMsg(el, msg);
      if (msg) ok = false;
    });
    return ok;
  }
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (el.classList && el.classList.contains('invalid') && el.value.trim()) { el.classList.remove('invalid'); el.setAttribute('aria-invalid', 'false'); setMsg(el, ''); }
  });
  /* native constraint errors (RFQ, account...) shown inline instead of a browser bubble */
  document.addEventListener('invalid', function (e) {
    var el = e.target; if (!el.closest || !el.closest('.b-page form')) return;
    e.preventDefault(); el.classList.add('invalid'); el.setAttribute('aria-invalid', 'true');
    setMsg(el, el.validity.valueMissing ? 'This field is required.' : (el.validationMessage || 'Please check this field.'));
  }, true);
  $$('form[data-validate], form[data-checkout]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      var scope = form;
      if (form.hasAttribute('data-checkout')) {
        var r = $('input[name=address_id]:checked', form);
        if (!r || r.value !== 'new') return;
        scope = $('[data-newaddr]', form);
      }
      if (!validateForm(form, scope)) { e.preventDefault(); var f = $('.invalid', scope); if (f) f.focus(); }
    });
  });

  /* ---------------------------------------------------------------- chat */
  var chat = $('[data-chat]');
  if (chat) {
    var conv = chat.getAttribute('data-conv'), me = Number(chat.getAttribute('data-me'));
    var log = $('[data-log]', chat), status = $('[data-status]', chat), typing = $('[data-typing]', chat);
    var input = $('[data-input]', chat), form = $('[data-form]', chat);
    var ws = null, attempt = 0, closedByUs = false, typingTimer = null, lastTypingSent = 0;
    var seen = {}, pending = {}, outbox = [];
    $$('.b-msg', log).forEach(function (li) { seen[li.getAttribute('data-id')] = 1; });
    var scroll = function () { log.scrollTop = log.scrollHeight; };
    var fmt = function (ts) { var d = new Date(String(ts).replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); };
    function addMsg(m) {
      // our own message coming back from the server: turn the instant bubble into the saved one
      if (m.cid && pending[m.cid]) { var p = pending[m.cid]; delete pending[m.cid]; p.classList.remove('sending'); if (m.id != null) { p.setAttribute('data-id', m.id); seen[m.id] = 1; } var pm = p.querySelector('.b-msg-meta'); if (pm) pm.textContent = m.name + ' - ' + fmt(m.created_at); return; }
      if (m.id != null && seen[m.id]) return; if (m.id != null) seen[m.id] = 1;
      var li = document.createElement('li'); li.className = 'b-msg' + (m.sender_id === me ? ' mine' : ''); if (m.id != null) li.setAttribute('data-id', m.id);
      var meta = document.createElement('div'); meta.className = 'b-msg-meta'; meta.textContent = m.name + ' - ' + fmt(m.created_at);
      var body = document.createElement('div'); body.className = 'b-msg-body'; body.textContent = m.body;
      li.appendChild(meta); li.appendChild(body); log.appendChild(li); scroll();
    }
    function setStatus(t, live) { status.textContent = t; status.classList.toggle('live', !!live); }
    function connect() {
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      ws = new WebSocket(proto + location.host + '/ws/chat/' + conv);
      ws.onopen = function () { attempt = 0; setStatus('Connected', true); };
      ws.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.type === 'history') { seen = {}; var keep = Object.keys(pending).map(function (k) { return pending[k]; }); log.textContent = ''; m.messages.forEach(addMsg); keep.forEach(function (li) { log.appendChild(li); }); scroll(); flush(); }
        else if (m.type === 'msg') { addMsg(m); typing.hidden = true; }
        else if (m.type === 'typing') { typing.hidden = false; typing.textContent = m.name + ' is typing...'; clearTimeout(typingTimer); typingTimer = setTimeout(function () { typing.hidden = true; }, 2500); }
        else if (m.type === 'presence') { var others = (m.online || []).filter(function (u) { return u !== me; }); setStatus(others.length ? 'Connected - the other party is online' : 'Connected', true); }
        else if (m.type === 'error') { setStatus(m.error, false); if (m.cid && pending[m.cid]) { pending[m.cid].classList.add('failed'); delete pending[m.cid]; } }
        else if (m.type === 'pong') { /* alive */ }
      };
      ws.onclose = function () {
        if (closedByUs) return;
        var delay = attempt === 0 ? 250 : Math.min(15000, 700 * Math.pow(2, attempt)) + Math.random() * 300; attempt++;
        setStatus('Disconnected. Reconnecting...', false);
        setTimeout(connect, delay);
      };
      ws.onerror = function () { try { ws.close(); } catch (_) { /* noop */ } };
    }
    window.addEventListener('beforeunload', function () { closedByUs = true; });
    var revive = function () { if (!ws || ws.readyState > 1) { attempt = 0; connect(); } };
    window.addEventListener('online', revive);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') revive(); });
    // messages typed while reconnecting are kept and sent as soon as the line is back
    function flush() { while (outbox.length && ws && ws.readyState === 1) ws.send(outbox.shift()); }
    form.addEventListener('submit', function (e) {
      var body = input.value.trim(); if (!body) { e.preventDefault(); return; }
      e.preventDefault();
      // show it instantly, the server confirms a moment later
      var cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      var li = document.createElement('li'); li.className = 'b-msg mine sending';
      var meta = document.createElement('div'); meta.className = 'b-msg-meta'; meta.textContent = 'Sending...';
      var bd = document.createElement('div'); bd.className = 'b-msg-body'; bd.textContent = body;
      li.appendChild(meta); li.appendChild(bd); log.appendChild(li); scroll(); pending[cid] = li;
      var frame = JSON.stringify({ type: 'msg', body: body, cid: cid });
      if (ws && ws.readyState === 1) ws.send(frame); else { outbox.push(frame); revive(); }
      input.value = ''; input.focus();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); return; }
      var now = Date.now();
      if (ws && ws.readyState === 1 && now - lastTypingSent > 1500) { lastTypingSent = now; ws.send(JSON.stringify({ type: 'typing' })); }
    });
    setInterval(function () { if (ws && ws.readyState === 1) ws.send('{"type":"ping"}'); }, 20000);
    scroll(); setStatus('Connecting...', false); connect();
  }
})();
