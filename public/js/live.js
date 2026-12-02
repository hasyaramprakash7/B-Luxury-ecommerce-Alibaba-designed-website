/* B Luxury live notifications: one WebSocket per signed-in page (/ws/notify).
   New messages, orders, quotes and approvals arrive instantly as a toast, a system notification
   (when allowed and the page is in the background), an unread count in the tab title, and a quiet
   refresh of the orders/messages page you are looking at. Reconnects by itself. */
(function () {
  'use strict';
  if (window.__blLive) return; window.__blLive = 1;
  var d = document, w = window, body = d.body;
  if (!body || !body.hasAttribute('data-signed-in') || !('WebSocket' in w)) return;

  var STORE = body.getAttribute('data-store');
  var ws = null, attempt = 0, unread = 0, baseTitle = d.title;

  // inside a vendor app, links to shared pages stay inside that app
  function local(link) {
    if (!link || link.charAt(0) !== '/') return link || '';
    if (STORE && /^\/(messages|orders?|rfq|account|notifications|cart|checkout|wishlist)(\/|$|\?)/.test(link)) return '/' + STORE + '/x' + link;
    return link;
  }
  function setUnread(n) {
    unread = Math.max(0, n | 0);
    d.title = (unread ? '(' + unread + ') ' : '') + baseTitle.replace(/^\(\d+\)\s*/, '');
    var els = d.querySelectorAll('[data-note-count]');
    for (var i = 0; i < els.length; i++) { els[i].textContent = unread > 99 ? '99+' : String(unread); els[i].hidden = !unread; }
    try { if (nav().setAppBadge) unread ? nav().setAppBadge(unread) : nav().clearAppBadge(); } catch (e) { /* unsupported */ }
  }
  function nav() { return navigator; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  function pushOn() { return store('bl_push') === '1'; }
  function csrf() { var m = d.querySelector('meta[name="csrf"]'); return m ? m.content : ''; }
  function keyBytes(s) { var t = s.replace(/-/g, '+').replace(/_/g, '/'); var b = atob(t + '==='.slice((t.length + 3) % 4)); var a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  // Web Push: subscribe this device so alerts arrive even when the app is closed
  function ensurePush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in w) || !('Notification' in w) || Notification.permission !== 'granted') return Promise.resolve(false);
    return fetch('/api/push/key').then(function (r) { return r.json(); }).then(function (k) {
      if (!k || !k.key) return false;
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.getSubscription().then(function (sub) {
          return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.key) });
        }).then(function (sub) {
          var j = sub.toJSON();
          var app = (STORE && body.getAttribute('data-store-name')) || ({ seller: 'B Luxury Seller', admin: 'B Luxury Admin' })[body.getAttribute('data-app')] || 'B Luxury';
          return fetch('/api/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf() },
            body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, scope: new URL(reg.scope).pathname, app: app }) });
        }).then(function (r) { if (r && r.ok) { store('bl_push', '1'); return true; } return false; });
      });
    }).catch(function () { return false; });
  }
  function enableAlerts() {
    store('bl_alerts_asked', '1');
    var ask = Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    return Promise.resolve(ask).then(function (p) { return p === 'granted' ? ensurePush() : false; });
  }
  // any [data-push-enable] button (account page) turns alerts on
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-push-enable]'); if (!b) return;
    e.preventDefault(); b.disabled = true;
    enableAlerts().then(function (ok) { b.disabled = false; b.textContent = ok ? 'Alerts are on' : (Notification.permission === 'denied' ? 'Blocked in browser settings' : 'Turn on alerts'); });
  });

  function toast(note) {
    var host = d.getElementById('toasts');
    if (!host) { host = d.createElement('div'); host.id = 'toasts'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite'); body.appendChild(host); }
    var t = d.createElement('div'); t.className = 'pwa-toast live-toast live-' + (note.kind || 'info').replace(/[^a-z]/g, '');
    var s = d.createElement('span'); s.textContent = note.body || 'New notification'; t.appendChild(s);
    if (note.link) {
      var b = d.createElement('a'); b.className = 'pwa-toast-btn'; b.href = local(note.link); b.textContent = 'Open'; t.appendChild(b);
    }
    host.appendChild(t);
    setTimeout(function () { t.remove(); }, 7000);
  }
  function system(note) {
    try {
      if (!('Notification' in w) || Notification.permission !== 'granted' || d.visibilityState === 'visible') return;
      if (pushOn()) return; // Web Push already shows it (avoids a double alert)
      var opts = { body: note.body, icon: '/icons/shopper-192.png', badge: '/icons/shopper-192.png', tag: (note.kind || 'note') + ':' + (note.link || ''), data: { url: local(note.link) || '/' } };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(function (r) { r.showNotification(titleFor(note), opts); });
      else new Notification(titleFor(note), opts);
    } catch (e) { /* ignore */ }
  }
  function titleFor(note) {
    var app = (STORE && body.getAttribute('data-store-name')) || 'B Luxury';
    return ({ message: 'New message', order: 'Order update', rfq: 'Quotation', approval: 'Approval' })[note.kind] ? app + ': ' + ({ message: 'New message', order: 'Order update', rfq: 'Quotation', approval: 'Approval' })[note.kind] : app;
  }
  // keep the page you are on up to date
  function refreshIfRelevant(note) {
    var p = location.pathname.replace(/^\/[a-z0-9-]+\/x(?=\/)/, '');
    var busy = d.activeElement && /INPUT|TEXTAREA|SELECT/.test(d.activeElement.tagName);
    var orders = note.kind === 'order' && /^\/(seller\/orders|orders)(\/|$)/.test(p);
    var inbox = note.kind === 'message' && /^\/(messages|seller\/inquiries)\/?$/.test(p);
    if ((orders || inbox) && !busy) setTimeout(function () { location.reload(); }, 1200);
  }

  function onNote(note) {
    setUnread(unread + 1);
    toast(note);
    system(note);
    refreshIfRelevant(note);
    try { if (navigator.vibrate && d.visibilityState === 'visible') navigator.vibrate(60); } catch (e) { /* ignore */ }
  }

  function connect() {
    if (ws && ws.readyState < 2) return;
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/notify'); } catch (e) { return retry(); }
    ws.onopen = function () { attempt = 0; };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'hello') setUnread(m.unread);
      else if (m.type === 'note') onNote(m);
    };
    ws.onclose = function (ev) { if (ev && (ev.code === 1008 || ev.code === 4401)) return; retry(); };
    ws.onerror = function () { try { ws.close(); } catch (e) { /* noop */ } };
  }
  var timer = null;
  function retry() {
    clearTimeout(timer);
    var delay = attempt === 0 ? 400 : Math.min(20000, 800 * Math.pow(2, attempt)) + Math.random() * 400;
    attempt++;
    timer = setTimeout(connect, delay);
  }
  setInterval(function () { if (ws && ws.readyState === 1) ws.send('{"type":"ping"}'); }, 25000);
  w.addEventListener('online', function () { attempt = 0; connect(); });
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'visible') { attempt = 0; connect(); } });

  // one gentle offer to allow system notifications (needs a tap, browsers require it)
  function offerAlerts() {
    try {
      if (!('Notification' in w) || Notification.permission !== 'default') return;
      if (localStorage.getItem('bl_alerts_asked')) return;
    } catch (e) { return; }
    setTimeout(function () {
      var host = d.getElementById('toasts'); if (!host) return;
      var t = d.createElement('div'); t.className = 'pwa-toast';
      var s = d.createElement('span'); s.textContent = 'Get alerts for new messages and orders?'; t.appendChild(s);
      var b = d.createElement('button'); b.type = 'button'; b.className = 'pwa-toast-btn'; b.textContent = 'Turn on';
      b.addEventListener('click', function () { enableAlerts(); t.remove(); });
      var x = d.createElement('button'); x.type = 'button'; x.className = 'pwa-toast-btn'; x.textContent = 'Not now';
      x.addEventListener('click', function () { try { localStorage.setItem('bl_alerts_asked', '1'); } catch (e) { /* ignore */ } t.remove(); });
      t.appendChild(b); t.appendChild(x); host.appendChild(t);
    }, 4000);
  }

  connect();
  offerAlerts();
  // keep this device's subscription registered (also after signing in as someone else)
  if ('Notification' in w && Notification.permission === 'granted') setTimeout(ensurePush, 1500);
})();
