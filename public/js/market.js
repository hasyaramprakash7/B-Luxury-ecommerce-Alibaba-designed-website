/* B Luxury storefront JS (owner: A2). Progressive enhancement; no deps. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var csrf = function () { var m = $('meta[name=csrf]'); return m ? m.content : ''; };
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  /* toast (global API: window.toast(msg, 'ok'|'err')) */
  function toast(msg, kind) {
    var box = $('#toasts'); if (!box) return;
    var t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg;
    box.appendChild(t); setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 300); }, 2800);
  }
  window.toast = toast;

  /* expose sticky header height to CSS */
  var tbEl = $('.topbar') || $('.seller-top');
  function tbH() { if (tbEl) document.documentElement.style.setProperty('--topbar-h', tbEl.offsetHeight + 'px'); }
  tbH(); window.addEventListener('resize', tbH);

  /* theme toggle (light / dark). Boot script in <head> applies the saved choice before paint. */
  var root = document.documentElement;
  function effTheme() { var t = root.getAttribute('data-theme'); if (t === 'dark' || t === 'light') return t; return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
  function syncTheme() { var d = effTheme() === 'dark'; $$('[data-theme-toggle]').forEach(function (b) { b.setAttribute('aria-checked', d ? 'true' : 'false'); b.setAttribute('aria-label', d ? 'Switch to light theme' : 'Switch to dark theme'); }); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-theme-toggle]'); if (!b) return;
    var next = effTheme() === 'dark' ? 'light' : 'dark'; root.setAttribute('data-theme', next);
    try { localStorage.setItem('bl_theme', next); } catch (err) { /* ignore */ }
    syncTheme();
  });
  if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncTheme); } catch (err) { /* old browsers */ } }
  syncTheme();

  /* lazy images fade-in */
  function lazyInit() {
    $$('img[loading=lazy], img[data-lazy]').forEach(function (img) {
      if (img.dataset.lazyInit) return; img.dataset.lazyInit = 1;
      img.setAttribute('data-lazy', '');
      var done = function () { img.classList.add('loaded'); };
      if (img.complete && img.naturalWidth) done(); else { img.addEventListener('load', done); img.addEventListener('error', function () { img.src = '/img/placeholder.svg'; done(); }); }
    });
  }

  /* mobile drawer */
  var drawer = $('[data-drawer]'), dbg = $('.drawer-bg');
  function drawerSet(open) { if (!drawer) return; drawer.classList.toggle('open', open); if (dbg) dbg.classList.toggle('open', open); document.body.classList.toggle('no-scroll', open); }
  $$('[data-drawer-open]').forEach(function (b) { b.addEventListener('click', function () { drawerSet(true); }); });
  $$('[data-drawer-close]').forEach(function (b) { b.addEventListener('click', function () { drawerSet(false); }); });

  /* mega menu */
  var mega = $('[data-mega]'), megaBtn = $('[data-mega-toggle]'), menuData = null, menuLoading = false;
  function renderMega(activeId) {
    var l = $('[data-mega-l]'), r = $('[data-mega-r]'); if (!menuData || !l) return;
    l.innerHTML = menuData.map(function (c) { return '<a href="/c/' + esc(c.slug) + '" data-cid="' + c.id + '" class="' + (c.id === activeId ? 'on' : '') + '">' + (c.icon || '') + '<span class="mn">' + esc(c.name) + '</span><span class="ch">›</span></a>'; }).join('') || '<div class="mega-load">No categories yet.</div>';
    var cur = menuData.filter(function (c) { return c.id === activeId; })[0] || menuData[0];
    if (cur) r.innerHTML = '<h4><a href="/c/' + esc(cur.slug) + '">' + esc(cur.name) + ' &rsaquo;</a></h4>' + (cur.children || []).map(function (s) { return '<a href="/c/' + esc(s.slug) + '">' + esc(s.name) + '</a>'; }).join('');
  }
  function loadMenu(cb) {
    if (menuData) return cb && cb();
    if (menuLoading) return; menuLoading = true;
    fetch('/menu.json').then(function (r) { return r.json(); }).then(function (j) { menuData = j.categories || []; renderMega(); cb && cb(); }).catch(function () { menuLoading = false; });
  }
  function megaSet(open) { if (!mega) return; mega.classList.toggle('open', open); megaBtn.classList.toggle('open', open); megaBtn.setAttribute('aria-expanded', open); if (open) loadMenu(); }
  if (megaBtn) {
    megaBtn.addEventListener('click', function (e) { e.stopPropagation(); megaSet(!mega.classList.contains('open')); });
    megaBtn.addEventListener('mouseenter', function () { megaSet(true); });
    mega.parentNode.addEventListener('mouseleave', function () { megaSet(false); });
    mega.addEventListener('mouseover', function (e) { var a = e.target.closest('[data-cid]'); if (a) renderMega(+a.dataset.cid); });
    document.addEventListener('click', function (e) { if (!mega.contains(e.target)) megaSet(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { megaSet(false); drawerSet(false); } });
  }

  /* home category rail flyout */
  $$('.cat-rail > a[data-fly]').forEach(function (a) {
    var fly = $('#' + a.dataset.fly); if (!fly) return;
    var show = function () { $$('.cat-fly.open').forEach(function (f) { f.classList.remove('open'); }); $$('.cat-rail > a.on').forEach(function (x) { x.classList.remove('on'); }); fly.classList.add('open'); a.classList.add('on'); };
    a.addEventListener('mouseenter', show); a.addEventListener('focus', show);
  });
  var rail = $('.cat-rail'); if (rail) rail.addEventListener('mouseleave', function () { $$('.cat-fly.open').forEach(function (f) { f.classList.remove('open'); }); $$('.cat-rail > a.on').forEach(function (x) { x.classList.remove('on'); }); });

  /* AI mode toggle (persisted) */
  var aiBtn = $('[data-ai-toggle]'), aiField = $('[data-ai-field]');
  if (aiBtn) {
    var setAi = function (on) { aiBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); if (aiField) aiField.value = on ? '1' : ''; store.set('bl_ai', on); };
    var initial = /[?&]ai=1/.test(location.search) || store.get('bl_ai') === true; setAi(initial);
    aiBtn.addEventListener('click', function () { setAi(aiBtn.getAttribute('aria-pressed') !== 'true'); });
  }
  /* image search (placeholder UX) */
  var imgBtn = $('[data-image-search]'), imgIn = $('[data-image-input]');
  if (imgBtn && imgIn) { imgBtn.addEventListener('click', function () { imgIn.click(); }); imgIn.addEventListener('change', function () { if (imgIn.files.length) toast('Image search is coming soon. Try describing the product with AI Mode.'); imgIn.value = ''; }); }

  /* typeahead */
  // search as you type: answers are cached per query, a newer keystroke cancels the older request,
  // matching words are highlighted, and inside a store only that store's products are suggested
  var sIn = $('[data-suggest]'), sBox = $('[data-suggest-box]'), sTimer = 0, sSel = -1, sSeq = 0, sCache = {}, sCtl = null;
  if (sIn && sBox) {
    var sStore = sIn.getAttribute('data-suggest-store') || '';
    var close = function () { sBox.classList.remove('open'); sSel = -1; };
    var mark = function (text, words) {
      text = String(text); if (!words || !words.length) return esc(text);
      // split the raw text on the words, then escape every piece (never mark inside escaped entities)
      var re = new RegExp('(' + words.map(function (w) { return String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
      return text.split(re).map(function (part, i) { return i % 2 ? '<b>' + esc(part) + '</b>' : esc(part); }).join('');
    };
    var show = function (j) {
      var items = j.suggestions || j.items || [];
      if (items.length < 2) return close();
      sBox.innerHTML = items.map(function (s, i) {
        var label = s.text || s.title || s;
        var href = s.href || '/search?q=' + encodeURIComponent(label);
        var kind = s.type === 'search' ? (j.similar ? 'similar' : 'search') : (s.price || s.type || '');
        return '<a href="' + esc(href) + '" role="option">' + (s.image ? '<img src="' + esc(s.image) + '" alt="" loading="lazy">' : (i === 0 ? '<span class="s-ico" aria-hidden="true">&#x2315;</span>' : '')) + '<span class="s-txt">' + (i === 0 ? esc(label) : mark(label, j.words)) + '</span><span class="s-kind">' + esc(kind) + '</span></a>';
      }).join('');
      sSel = -1; sBox.classList.add('open');
    };
    var lookup = function () {
      var q = sIn.value.trim().replace(/\s+/g, ' ');
      if (q.length < (sStore ? 1 : 2)) return close();
      var key = q.toLowerCase();
      if (sCache[key]) return show(sCache[key]);
      var seq = ++sSeq;
      if (sCtl) try { sCtl.abort(); } catch (e) { /* old browser */ }
      sCtl = 'AbortController' in window ? new AbortController() : null;
      fetch('/suggest.json?q=' + encodeURIComponent(q) + (sStore ? '&store=' + encodeURIComponent(sStore) : ''), sCtl ? { signal: sCtl.signal } : {})
        .then(function (r) { return r.json(); })
        .then(function (j) { sCache[key] = j; if (seq === sSeq) show(j); })
        .catch(function (e) { if (!e || e.name !== 'AbortError') close(); });
    };
    sIn.addEventListener('input', function () {
      clearTimeout(sTimer);
      var key = sIn.value.trim().replace(/\s+/g, ' ').toLowerCase();
      if (sCache[key]) return lookup();
      sTimer = setTimeout(lookup, 90);
    });
    sIn.addEventListener('focus', function () { if (sIn.value.trim()) lookup(); });
    sIn.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    sIn.addEventListener('keydown', function (e) {
      var links = $$('a', sBox); if (!sBox.classList.contains('open') || !links.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sSel = (sSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length; links.forEach(function (a, i) { a.classList.toggle('sel', i === sSel); }); }
      else if (e.key === 'Enter' && sSel >= 0) { e.preventDefault(); location.href = links[sSel].href; }
    });
    document.addEventListener('click', function (e) { if (!sBox.contains(e.target) && e.target !== sIn) close(); });
  }

  /* gallery */
  var gm = $('[data-gal-main]');
  if (gm) {
    var gi = $('img', gm);
    $$('[data-gal-thumb]').forEach(function (b) { b.addEventListener('click', function () { gi.src = b.dataset.galThumb; $$('[data-gal-thumb]').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on'); gm.classList.remove('zoom'); }); });
    gm.addEventListener('click', function () { gm.classList.toggle('zoom'); });
    gm.addEventListener('mousemove', function (e) { if (!gm.classList.contains('zoom')) return; var r = gm.getBoundingClientRect(); gi.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + '% ' + ((e.clientY - r.top) / r.height * 100) + '%'; });
    gm.addEventListener('mouseleave', function () { gm.classList.remove('zoom'); });
  }

  /* tier price vs quantity */
  var qIn = $('[data-qty]'), tierBox = $('.tier-table[data-tiers]');
  if (qIn) {
    var money = function (c) { return '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var tiers = []; try { tiers = JSON.parse(tierBox ? tierBox.dataset.tiers : qIn.dataset.tiers || '[]'); } catch (e) { tiers = []; }
    var moq = parseInt(qIn.dataset.moq || qIn.min || '1', 10) || 1;
    var upd = function () {
      var q = Math.max(parseInt(qIn.value, 10) || 0, 0), price = tiers.length ? tiers[0][2] : 0, idx = 0;
      tiers.forEach(function (t, i) { if (q >= t[0]) { price = t[2]; idx = i; } });
      $$('.tier-table .tier').forEach(function (el, i) { el.classList.toggle('active', i === idx && q >= moq); });
      var w = $('[data-moq-warn]');
      $$('[data-unit-price]').forEach(function (u) { u.textContent = money(price); }); $$('[data-total]').forEach(function (t) { t.textContent = money(price * q); });
      if (w) w.hidden = q >= moq;
    };
    qIn.addEventListener('input', upd);
    $$('[data-qty-step]').forEach(function (b) { b.addEventListener('click', function () { var s = parseInt(b.dataset.qtyStep, 10), cur = parseInt(qIn.value, 10) || moq; qIn.value = Math.max(moq, cur + s); upd(); }); });
    $$('form [data-qty-mirror]').forEach(function (m) { qIn.addEventListener('input', function () { m.value = qIn.value; }); });
    upd();
  }
  /* variants -> hidden JSON */
  $$('form[data-variants-form]').forEach(function (f) {
    f.addEventListener('submit', function () {
      var o = {}; $$('input[data-variant]:checked', document).forEach(function (r) { o[r.dataset.variant] = r.value; });
      $$('input[name=variants]', f).forEach(function (h) { h.value = JSON.stringify(o); });
      $$('[data-qty-mirror]', f).forEach(function (m) { if (qIn) m.value = qIn.value; });
    });
  });

  /* live cart count badge (header + store bar). Also refreshed when a page is restored from the back/forward cache. */
  function setCartCount(n) {
    $$('[data-cart-count]').forEach(function (el) { el.textContent = n > 99 ? '99+' : String(n); el.hidden = !(n > 0); });
    $$('.bottomnav [href="/cart"]').forEach(function (a) { var c = $('.count', a); if (c) { c.textContent = n; c.hidden = !(n > 0); } });
  }
  function loadCartCount() {
    if (!$('[data-cart-count]')) return;
    fetch('/api/cart/count' + (document.body.getAttribute('data-store') && /vendor-(app|scope)/.test(document.documentElement.className) ? '?shop=' + encodeURIComponent(document.body.getAttribute('data-store')) : ''), { headers: { accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.json(); }).then(function (d) { setCartCount(parseInt(d.lines != null ? d.lines : d.count, 10) || 0); }).catch(function () { });
  }
  window.blSetCartCount = setCartCount;
  loadCartCount();
  window.addEventListener('pageshow', function (e) { if (e.persisted) loadCartCount(); });

  /* tabs */
  $$('[data-tabs]').forEach(function (wrap) {
    var tabs = $$('.tab', wrap);
    var show = function (name) { tabs.forEach(function (t) { t.classList.toggle('active', t.dataset.tab === name); }); $$('.tab-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'tab-' + name); }); };
    tabs.forEach(function (t) { t.addEventListener('click', function () { show(t.dataset.tab); try { history.replaceState(null, '', '#' + t.dataset.tab); } catch (e) { } }); });
    var h = location.hash.slice(1); if (h && tabs.some(function (t) { return t.dataset.tab === h; })) show(h);
  });

  /* mobile filter drawer */
  var fBg = null;
  function filterSet(open) {
    var f = $('.filters'); if (!f) return;
    if (!fBg) { fBg = document.createElement('div'); fBg.className = 'sheet-bg'; fBg.addEventListener('click', function () { filterSet(false); }); document.body.appendChild(fBg); }
    f.classList.toggle('open', open); fBg.classList.toggle('open', open); document.body.classList.toggle('no-scroll', open);
  }
  $$('[data-filter-toggle]').forEach(function (b) { b.addEventListener('click', function () { var f = $('.filters'); filterSet(!(f && f.classList.contains('open'))); }); });
  $$('[data-filter-close]').forEach(function (b) { b.addEventListener('click', function () { filterSet(false); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') filterSet(false); });
  $$('form[data-autosubmit] input[type=checkbox], form[data-autosubmit] select').forEach(function (el) { el.addEventListener('change', function () { el.form.submit(); }); });

  /* wishlist heart (works on cards without a form) */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-wish]'); if (!b) return; e.preventDefault();
    var fd = new URLSearchParams(); fd.set('product_id', b.dataset.wish); fd.set('_csrf', csrf());
    fetch('/wishlist/toggle', { method: 'POST', body: fd, headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, credentials: 'same-origin', redirect: 'manual' })
      .then(function (r) {
        if (r.status === 401 || r.type === 'opaqueredirect' || r.status === 0) { toast('Please sign in to save items'); setTimeout(function () { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search); }, 900); return; }
        b.style.color = b.style.color ? '' : 'var(--danger)'; toast('Wishlist updated', 'ok');
      }).catch(function () { toast('Could not update wishlist', 'err'); });
  });

  /* compare tray (localStorage) */
  var KEY = 'bl_compare';
  var cmp = (store.get(KEY) || []).filter(function (x) { return x && x.id; }).slice(0, 4);
  var tray = $('[data-cmp-tray]');
  function cmpRender() {
    $$('[data-compare]').forEach(function (c) { c.checked = cmp.some(function (x) { return String(x.id) === c.dataset.compare; }); });
    if (!tray) return;
    tray.classList.toggle('open', cmp.length > 0);
    $('[data-cmp-items]', tray).innerHTML = cmp.map(function (x) { return '<span class="cmp-item"><span>' + esc(x.title) + '</span><button type="button" data-cmp-rm="' + x.id + '" aria-label="Remove">&times;</button></span>'; }).join('');
    $('[data-cmp-go]', tray).href = '/compare?ids=' + cmp.map(function (x) { return x.id; }).join(',');
    $('[data-cmp-go]', tray).style.display = cmp.length > 1 ? '' : 'none';
  }
  document.addEventListener('change', function (e) {
    var c = e.target.closest && e.target.closest('[data-compare]'); if (!c) return;
    var id = +c.dataset.compare;
    if (c.checked) { if (cmp.length >= 4) { c.checked = false; return toast('You can compare up to 4 products'); } if (!cmp.some(function (x) { return x.id === id; })) cmp.push({ id: id, title: c.dataset.title || ('#' + id) }); }
    else cmp = cmp.filter(function (x) { return x.id !== id; });
    store.set(KEY, cmp); cmpRender();
  });
  document.addEventListener('click', function (e) {
    var r = e.target.closest('[data-cmp-rm]'); if (r) { cmp = cmp.filter(function (x) { return String(x.id) !== r.dataset.cmpRm; }); store.set(KEY, cmp); cmpRender(); }
    if (e.target.closest('[data-cmp-clear]')) { cmp = []; store.set(KEY, cmp); cmpRender(); }
  });
  $$('[data-cmp-add]').forEach(function (b) { b.addEventListener('click', function () { var id = +b.dataset.cmpAdd; if (cmp.length >= 4) return toast('You can compare up to 4 products'); if (!cmp.some(function (x) { return x.id === id; })) cmp.push({ id: id, title: b.dataset.title || '#' + id }); store.set(KEY, cmp); cmpRender(); toast('Added to compare', 'ok'); }); });

  /* bottom nav highlight */
  var p = location.pathname, nav = p === '/' ? 'home' : /^\/categor|^\/c\//.test(p) ? 'categories' : /^\/messages/.test(p) ? 'messages' : /^\/cart/.test(p) ? 'cart' : /^\/(account|login|signup|orders)/.test(p) ? 'account' : '';
  $$('.bottomnav a').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === nav); });

  /* toasts from ?msg= */
  var mm = /[?&]toast=([^&]+)/.exec(location.search); if (mm) { toast(decodeURIComponent(mm[1].replace(/\+/g, ' '))); }

  cmpRender(); lazyInit();
  new MutationObserver(lazyInit).observe(document.body, { childList: true, subtree: true });
})();

/* highlight the active tab in the bottom bar */
(function () {
  var links = document.querySelectorAll('.bottomnav a[href]'), path = location.pathname.replace(/\/$/, '') || '/', best = null, len = -1;
  links.forEach(function (a) {
    var h = (a.getAttribute('href') || '').split('?')[0].replace(/\/$/, '') || '/';
    if ((path === h || (h.split('/').length > 2 && path.indexOf(h + '/') === 0)) && h.length > len) { best = a; len = h.length; }
  });
  if (best) best.classList.add('on');
})();

/* Cart scope: inside an installed vendor app the cart is that vendor's only; in the B Luxury app / website a vendor store shares the one cart with every vendor. */
(function () {
  var slug = document.body.getAttribute('data-store');
  if (!slug || /vendor-(app|scope)/.test(document.documentElement.className)) return;
  var own = '/' + slug + '/cart';
  document.querySelectorAll('a[href="' + own + '"]').forEach(function (a) { a.setAttribute('href', '/cart'); });
  document.querySelectorAll('input[name=redirect]').forEach(function (i) { if (i.value === own) i.value = '/cart'; });
})();

/* Pull to refresh on the home page (B Luxury home and every vendor's home):
   pull down from the top, a small spinner appears, release to reload. */
(function () {
  var b = document.body, slug = b && b.getAttribute('data-store');
  var p = location.pathname;
  var home = p === '/' || (slug && (p === '/' + slug + '/' || p === '/' + slug));
  if (!home || !('ontouchstart' in window)) return;
  document.documentElement.classList.add('ptr-on');
  var ind = document.createElement('div');
  ind.className = 'ptr'; ind.setAttribute('aria-hidden', 'true');
  ind.innerHTML = '<span class="ptr-spin"></span>';
  b.appendChild(ind);
  var y0 = null, pull = 0, MAX = 90, GO = 64, busy = false;
  function top() { var h = document.querySelector('.store-top,.topbar'); return h ? Math.max(0, h.getBoundingClientRect().bottom) : 0; }
  function show(d) {
    ind.style.top = top() + 'px';
    ind.style.transform = 'translate(-50%,' + (d - 44) + 'px)';
    ind.style.opacity = Math.min(1, d / GO);
    ind.firstChild.style.transform = 'rotate(' + d * 4 + 'deg)';
    ind.classList.toggle('ready', d >= GO);
  }
  window.addEventListener('touchstart', function (e) {
    if (busy || window.scrollY > 0 || e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; pull = 0;
  }, { passive: true });
  window.addEventListener('touchmove', function (e) {
    if (y0 === null || busy) return;
    var dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { if (pull) { pull = 0; show(0); } return; }
    pull = Math.min(MAX, dy * 0.55);
    show(pull);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener('touchend', function () {
    if (y0 === null || busy) return;
    y0 = null;
    if (pull >= GO) {
      busy = true; ind.classList.add('spinning'); show(GO);
      location.reload();
    } else { ind.style.transition = 'transform .2s, opacity .2s'; show(0); setTimeout(function () { ind.style.transition = ''; }, 220); }
    pull = 0;
  });
})();
