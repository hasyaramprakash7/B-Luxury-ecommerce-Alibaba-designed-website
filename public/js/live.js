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
      b.addEventListener('click', function () { try { localStorage.setItem('bl_alerts_asked', '1'); } catch (e) { /* ignore */ } Notification.requestPermission(); t.remove(); });
      var x = d.createElement('button'); x.type = 'button'; x.className = 'pwa-toast-btn'; x.textContent = 'Not now';
      x.addEventListener('click', function () { try { localStorage.setItem('bl_alerts_asked', '1'); } catch (e) { /* ignore */ } t.remove(); });
      t.appendChild(b); t.appendChild(x); host.appendChild(t);
    }, 4000);
  }

  connect();
  offerAlerts();
})();
