/* B Luxury PWA helper: service worker, install prompts, update + offline toasts. No dependencies. */
(function () {
  'use strict';
  if (window.__blPwa) return; window.__blPwa = 1;
  var d = document, w = window, nav = navigator;
  var APPS = {
    shopper: { name: 'B Luxury', target: '/' },
    seller: { name: 'B Luxury Seller', target: '/seller?install=1' },
    admin: { name: 'B Luxury Admin', target: '/admin?install=1' }
  };

  function store(op, k, v) {
    try { return op === 'get' ? w.localStorage.getItem(k) : w.localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function appFromPath() {
    var p = location.pathname;
    if (p === '/admin' || p.indexOf('/admin/') === 0) return 'admin';
    if (p === '/seller' || p.indexOf('/seller/') === 0) return 'seller';
    return 'shopper';
  }
  // A vendor storefront is its own installable app (own manifest, logo, scope = /<slug>/).
  var STORE = null;
  function readStore() {
    var b = d.body;
    if (b && b.getAttribute('data-store')) {
      STORE = { slug: b.getAttribute('data-store'), name: b.getAttribute('data-store-name') || 'Store' };
      APPS.store = { name: STORE.name, target: '/' + STORE.slug };
      return true;
    }
    return false;
  }
  function currentApp() {
    if (readStore()) return 'store';
    var l = d.querySelector('link[rel="manifest"]');
    var m = l && /\/manifest\/(shopper|seller|admin)\.webmanifest/.exec(l.getAttribute('href') || '');
    return m ? m[1] : appFromPath();
  }
  var APP = currentApp();
  var standalone = (w.matchMedia && w.matchMedia('(display-mode: standalone)').matches) || nav.standalone === true;
  var ua = nav.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  var deferred = null;
  // a vendor store is "installed" only when this window IS that vendor's app (not when browsing it inside the B Luxury app)
  var installed = standalone && (!STORE || d.documentElement.classList.contains('vendor-app'));

  // ---------- toasts
  function toast(msg, opts) {
    opts = opts || {};
    var host = d.getElementById('toasts');
    if (!host) { host = d.createElement('div'); host.id = 'toasts'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite'); d.body.appendChild(host); }
    var t = d.createElement('div');
    t.className = 'pwa-toast' + (opts.cls ? ' ' + opts.cls : '');
    var s = d.createElement('span'); s.textContent = msg; t.appendChild(s);
    if (opts.action) {
      var b = d.createElement('button'); b.type = 'button'; b.className = 'pwa-toast-btn'; b.textContent = opts.action;
      b.addEventListener('click', function () { opts.onAction && opts.onAction(); t.remove(); });
      t.appendChild(b);
    }
    host.appendChild(t);
    if (opts.ms !== 0) setTimeout(function () { t.remove(); }, opts.ms || 4000);
    return t;
  }

  // ---------- visibility of install controls
  function canInstallHere() { return !!deferred || (isIOS && !installed) || (!!STORE && !installed); }
  function refresh() {
    var els = d.querySelectorAll('[data-install]');
    for (var i = 0; i < els.length; i++) els[i].hidden = installed || !canInstallHere();
    var apps = d.querySelectorAll('[data-install-app]');
    for (var j = 0; j < apps.length; j++) {
      var a = apps[j].getAttribute('data-install-app');
      apps[j].hidden = installed && a === APP;
    }
  }

  // ---------- instruction sheet
  var sheet, lastFocus;
  function closeSheet() {
    if (!sheet) return;
    sheet.remove(); sheet = null;
    d.removeEventListener('keydown', onKey);
    lastFocus && lastFocus.focus && lastFocus.focus();
  }
  function onKey(e) {
    if (e.key === 'Escape') closeSheet();
    else if (e.key === 'Tab' && sheet) {
      var f = sheet.querySelectorAll('button,a[href]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  function showSheet(app) {
    closeSheet();
    lastFocus = d.activeElement;
    var name = APPS[app].name;
    var steps = isIOS
      ? ['Open this page in <b>Safari</b> (not inside another app).', 'Tap the <b>Share</b> button at the bottom of the screen.', 'Scroll and choose <b>Add to Home Screen</b>, then tap <b>Add</b>.']
      : ['Open your browser menu (the three dots) or look for the install icon in the address bar.', 'Choose <b>Install app</b> or <b>Add to Home screen</b>.', 'Confirm. ' + name + ' appears with its own icon.'];
    var link = STORE ? location.origin + '/' + STORE.slug + '/' : '';
    var SHARE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
    var short = name.replace(/[<>&]/g, '');
    if (isIOS) steps = STORE && standalone
      ? ['Open this store in <b>Safari</b>.', 'Tap the <b>Share</b> button ' + SHARE + ' at the bottom of Safari.', 'Tap <b>Add to Home Screen</b>, then <b>Add</b>.', short + ' appears on your home screen with its own logo.']
      : ['Make sure you are in <b>Safari</b> (not inside another app).', 'Tap the <b>Share</b> button ' + SHARE + ' at the bottom of the screen.', 'Scroll down and tap <b>Add to Home Screen</b>.', 'Tap <b>Add</b> (top right). ' + short + ' appears on your home screen.'];
    else if (STORE && standalone) steps = ['Tap the menu &#8942; at the top right and choose <b>Open in Chrome</b>.', 'In Chrome tap <b>Install</b> on ' + short + ' (or menu &#8942; &rarr; <b>Install app</b>).']; 
    sheet = d.createElement('div');
    sheet.className = 'pwa-sheet-wrap';
    sheet.innerHTML = '<div class="pwa-sheet-bg" data-close></div><div class="pwa-sheet" role="dialog" aria-modal="true" aria-labelledby="pwa-sheet-t">' +
      '<img src="' + ((app === 'store' && d.querySelector('link[rel="icon"]')) ? d.querySelector('link[rel="icon"]').getAttribute('href') : '/icons/' + app + '-192.png') + '" width="56" height="56" alt="" class="pwa-sheet-icon">' +
      '<h2 id="pwa-sheet-t">Install ' + name + '</h2><ol>' + steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>' +
      '<button type="button" class="btn btn-primary pwa-sheet-ok" data-close>Got it</button></div>';
    d.body.appendChild(sheet);
    sheet.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-close]')) closeSheet(); });
    d.addEventListener('keydown', onKey);
    var ok = sheet.querySelector('.pwa-sheet-ok'); ok && ok.focus();
  }

  // ---------- install action
  function install(app, afterWait) {
    app = app || APP;
    if (app !== APP) { location.href = APPS[app].target; return; }
    if (deferred) {
      // Chrome offers the install: one tap installs the app directly
      var p = deferred; deferred = null;
      p.prompt();
      p.userChoice.then(function (r) { if (r && r.outcome === 'accepted') { installed = true; } refresh(); }).catch(function () { refresh(); });
      refresh();
      return;
    }
    if (!isIOS && !standalone && !afterWait) {
      // Chrome may fire its install event a moment after load: wait briefly, then try again once
      if (waiting) return;
      waiting = true;
      var n = 0, t = setInterval(function () {
        n++;
        if (deferred || n > 12) { clearInterval(t); waiting = false; install(app, true); }
      }, 150);
      return;
    }
    if (STORE && !installed && !isIOS && APPS_HOST !== location.host) {
      // Chrome does not offer this store's install here (inside the B Luxury app, or because the
      // B Luxury app already covers this address). The vendor-app address always gets Chrome's
      // install, so open the store there.
      var path = '/' + STORE.slug + '/?install=1', url = 'https://' + APPS_HOST + path;
      if (standalone) {
        // a new-window link to the vendor-app address opens real Chrome from the installed B Luxury app (tested on Android)
        var a = d.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
        d.body.appendChild(a); a.click(); a.remove();
      } else location.href = url;
      return;
    }
    showSheet(app);
  }
  var waiting = false;
  var APPS_HOST = location.host.replace(/^bluxury-ecommerce-website\./, 'bluxury-apps.');

  d.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-install],[data-install-app],[data-copy-link]');
    if (!t) return;
    if (t.hasAttribute('data-copy-link')) {
      var link = t.getAttribute('data-copy-link');
      var done = function () { toast('Link copied'); };
      if (nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(link).then(done, function () { w.prompt('Copy this link', link); });
      else w.prompt('Copy this link', link);
      return;
    }
    e.preventDefault();
    install(t.getAttribute('data-install-app') || APP);
  });

  w.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; refresh(); maybeBanner(); });
  w.addEventListener('appinstalled', function () {
    installed = true; deferred = null; refresh();
    var b = d.querySelector('.pwa-banner'); b && b.remove();
    toast(APPS[APP].name + ' installed');
  });
  try {
    var mq = w.matchMedia('(display-mode: standalone)');
    var onMq = function (e) { if (e.matches) { installed = true; refresh(); } };
    mq.addEventListener ? mq.addEventListener('change', onMq) : mq.addListener && mq.addListener(onMq);
  } catch (e) {}

  // ---------- ?install=1 banner
  var bannerShown = false;
  function maybeBanner() {
    if (bannerShown || installed) return;
    if (!/[?&]install=1\b/.test(location.search)) return;
    if (store('get', 'pwa-dismiss-' + APP + (STORE ? STORE.slug : '')) === '1') return;
    if (!canInstallHere() && !d.body) return;
    bannerShown = true;
    var b = d.createElement('div');
    b.className = 'pwa-banner'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Install app');
    var ic = d.querySelector('link[rel="icon"]');
    b.innerHTML = '<img src="' + (APP === 'store' && ic ? ic.getAttribute('href') : '/icons/' + APP + '-192.png') + '" width="40" height="40" alt=""><span class="pwa-banner-t"><b>Install ' + APPS[APP].name + '</b><small>Faster access from your home screen</small></span>' +
      '<button type="button" class="btn btn-primary btn-sm" data-banner-install>Install</button><button type="button" class="pwa-banner-x" aria-label="Dismiss" data-banner-x>&times;</button>';
    d.body.appendChild(b);
    b.querySelector('[data-banner-install]').addEventListener('click', function () { install(APP); });
    b.querySelector('[data-banner-x]').addEventListener('click', function () { store('set', 'pwa-dismiss-' + APP + (STORE ? STORE.slug : ''), '1'); b.remove(); });
  }

  // ---------- online / offline
  var offlineToast;
  w.addEventListener('offline', function () { offlineToast = toast('You are offline. Some pages may be unavailable.', { cls: 'pwa-toast-warn', ms: 0 }); });
  w.addEventListener('online', function () { offlineToast && offlineToast.remove(); offlineToast = null; toast('Back online'); });

  // ---------- service worker
  // A store opened inside the installed B Luxury app belongs to B Luxury: one service worker, one update button.
  var inMainApp = !!STORE && standalone && !installed;
  function swScope() {
    if (STORE && !inMainApp) return '/' + STORE.slug + '/';
    if (STORE) return '/';
    var p = location.pathname;
    if (p === '/admin' || p.indexOf('/admin/') === 0) return '/admin';
    if (p === '/seller' || p.indexOf('/seller') === 0) return '/seller';
    return '/';
  }
  var updateBar;
  function showUpdate(reg) {
    if (updateBar) return;
    if (!standalone) {
      // plain browser tab: apply quietly, no button (update buttons are for installed apps only)
      if (reg.waiting) { quiet = true; reg.waiting.postMessage('SKIP_WAITING'); }
      return;
    }
    var name = inMainApp ? APPS.shopper.name : (STORE && STORE.name) || (APPS[APP] && APPS[APP].name) || 'the app';
    updateBar = d.createElement('div');
    updateBar.className = 'pwa-update'; updateBar.setAttribute('role', 'status');
    var t = d.createElement('span'); t.innerHTML = '<b>New version available</b><br><small>Update ' + name.replace(/[<>&]/g, '') + ' to get the latest features.</small>';
    var b = d.createElement('button'); b.type = 'button'; b.className = 'btn btn-gold btn-sm'; b.textContent = 'Update';
    b.addEventListener('click', function () {
      b.disabled = true; b.textContent = 'Updating…';
      var go = function () { reg.waiting ? reg.waiting.postMessage('SKIP_WAITING') : location.reload(); setTimeout(function () { location.reload(); }, 1500); };
      if (w.caches && caches.keys) caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('bl-pages') === 0; }).map(function (k) { return caches.delete(k); })); }).then(go, go); else go();
    });
    var x = d.createElement('button'); x.type = 'button'; x.className = 'pwa-banner-x'; x.setAttribute('aria-label', 'Later'); x.innerHTML = '&times;';
    x.addEventListener('click', function () { updateBar.remove(); updateBar = null; });
    updateBar.appendChild(t); updateBar.appendChild(b); updateBar.appendChild(x); d.body.appendChild(updateBar);
  }
  if ('serviceWorker' in nav) {
    var reloading = false, quiet = false;
    nav.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading || quiet || !w.__pwaHadController) return;
      reloading = true; location.reload();
    });
    w.__pwaHadController = !!nav.serviceWorker.controller;
    var reg = function () {
      if (inMainApp && nav.serviceWorker.getRegistrations) {
        // drop per-store workers picked up while browsing stores in the B Luxury app (the store's own app re-registers its own)
        nav.serviceWorker.getRegistrations().then(function (rs) {
          rs.forEach(function (x) { var sp = new URL(x.scope).pathname; if (sp !== '/' && sp.indexOf('/admin') !== 0 && sp.indexOf('/seller') !== 0) x.unregister(); });
        }).catch(function () {});
      }
      nav.serviceWorker.register('/sw.js', { scope: swScope() }).then(function (r) {
        if (r.waiting && nav.serviceWorker.controller) showUpdate(r);
        d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'visible') r.update().catch(function () {}); });
        setInterval(function () { r.update().catch(function () {}); }, 30 * 60 * 1000);
        r.addEventListener('updatefound', function () {
          var n = r.installing;
          n && n.addEventListener('statechange', function () {
            if (n.state === 'installed' && nav.serviceWorker.controller) showUpdate(r);
          });
        });
      }).catch(function () {});
    };
    if (d.readyState === 'complete') reg(); else w.addEventListener('load', reg);
  }

  // signed out: stop Web Push alerts for the previous account on this device
  function dropPush() {
    try { if (localStorage.getItem('bl_push') !== '1' || !d.body || d.body.hasAttribute('data-signed-in')) return; localStorage.removeItem('bl_push'); } catch (e) { return; }
    if (!('serviceWorker' in nav) || !nav.serviceWorker.getRegistrations) return;
    nav.serviceWorker.getRegistrations().then(function (rs) {
      rs.forEach(function (r) {
        r.pushManager && r.pushManager.getSubscription().then(function (s) {
          if (!s) return;
          fetch('/api/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint }) }).catch(function () {});
          s.unsubscribe();
        });
      });
    }).catch(function () {});
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', dropPush); else dropPush();

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', function () { refresh(); maybeBanner(); });
  else { refresh(); maybeBanner(); }
  if (!navigator.onLine) w.dispatchEvent(new Event('offline'));
})();
