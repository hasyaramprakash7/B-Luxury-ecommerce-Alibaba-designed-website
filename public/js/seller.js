/* B Luxury - seller center + storefront behaviour (A3). No dependencies. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function toast(msg) {
    var box = document.getElementById('toasts');
    if (!box) { try { alert(msg); } catch (e) {} return; }
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); }
      ta.remove();
    });
  }
  var csrfMeta = function () { var m = $('meta[name="csrf"]'); return m ? m.content : ''; };

  /* ---- copy / share / QR download ---- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-copy],[data-share-url],[data-qr-download],.rep-x,[data-add],[data-st-nav]') : null;
    if (!t) return;
    if (t.hasAttribute('data-copy')) {
      var label = t.getAttribute('data-copy-label') || t.textContent;
      copyText(t.getAttribute('data-copy')).then(function () { t.textContent = 'Copied ✓'; toast('Store link copied'); setTimeout(function () { t.textContent = label; }, 1800); },
        function () { var i = $('#store-url'); if (i) { i.select(); } toast('Press Ctrl+C to copy'); });
    } else if (t.hasAttribute('data-share-url')) {
      var url = t.getAttribute('data-share-url');
      if (navigator.share) navigator.share({ title: t.getAttribute('data-share-title') || document.title, text: t.getAttribute('data-share-text') || '', url: url }).catch(function () {});
      else copyText(url).then(function () { toast('Link copied - paste it anywhere to share'); });
    } else if (t.hasAttribute('data-qr-download')) {
      e.preventDefault();
      var svg = t.parentNode.querySelector('svg'); if (!svg) return;
      var xml = new XMLSerializer().serializeToString(svg);
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' })); a.download = 'store-qr.svg';
      document.body.appendChild(a); a.click(); a.remove();
    } else if (t.classList.contains('rep-x')) {
      var row = t.closest('.rep-row'), rep = row && row.parentNode;
      if (row) row.remove();
      if (rep && rep.hasAttribute('data-rep') && !rep.children.length && rep.getAttribute('data-rep') === 'tiers') addRow('tiers');
    } else if (t.hasAttribute('data-add')) {
      addRow(t.getAttribute('data-add'));
    } else if (t.hasAttribute('data-st-nav')) {
      var nav = t.closest('.st-nav'); var open = nav.classList.toggle('open'); t.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  });
  function addRow(kind) {
    var tpl = $('template[data-tpl="' + kind + '"]'), host = $('[data-rep="' + kind + '"]');
    if (!tpl || !host) return;
    host.appendChild(tpl.content.cloneNode(true));
    var last = host.lastElementChild; var inp = last && last.querySelector('input'); if (inp) inp.focus();
  }

  /* ---- confirm on destructive buttons ---- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-confirm]') : null;
    if (b && !window.confirm(b.getAttribute('data-confirm'))) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  /* ---- bulk selection in product list ---- */
  $$('form[data-bulk]').forEach(function (f) {
    var all = $('[data-bulk-all]', f), bar = $('.sc-bulk', f), cnt = $('[data-bulk-count]', f);
    function sync() {
      var items = $$('[data-bulk-item]', f), n = items.filter(function (i) { return i.checked; }).length;
      if (bar) bar.hidden = n === 0; if (cnt) cnt.textContent = n;
      if (all) { all.checked = n > 0 && n === items.length; all.indeterminate = n > 0 && n < items.length; }
    }
    f.addEventListener('change', function (e) {
      if (e.target === all) $$('[data-bulk-item]', f).forEach(function (i) { i.checked = all.checked; });
      sync();
    });
  });

  /* ---- theme color preview ---- */
  var ti = $('[data-theme-input]');
  if (ti) ti.addEventListener('input', function () {
    var p = $('[data-theme-prev]'), c = $('[data-theme-code]');
    if (p) p.style.setProperty('--accent', ti.value); if (c) c.textContent = ti.value;
  });

  /* ---- image uploader ---- */
  var MAX = 5 * 1024 * 1024;
  function initUploader(root) {
    var multi = root.getAttribute('data-multi') === '1', name = root.getAttribute('data-name');
    var csrf = root.getAttribute('data-csrf') || csrfMeta();
    var list = $('.up-list', root), input = $('.up-file', root), drop = $('.up-drop', root), status = $('.up-status', root);
    var dragEl = null;
    function say(m, err) { status.textContent = m || ''; status.classList.toggle('is-err', !!err); }
    function refresh() { $$('.up-item', list).forEach(function (li, i) { li.classList.toggle('is-cover', multi && i === 0); }); }
    function wire(li) {
      li.addEventListener('dragstart', function (e) { dragEl = li; li.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', 'x'); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
      li.addEventListener('dragend', function () { li.classList.remove('dragging'); dragEl = null; refresh(); });
      li.addEventListener('dragover', function (e) {
        if (!dragEl || dragEl === li) return; e.preventDefault();
        var r = li.getBoundingClientRect(), after = (e.clientX - r.left) > r.width / 2;
        list.insertBefore(dragEl, after ? li.nextSibling : li);
      });
    }
    $$('.up-item', list).forEach(wire);
    function add(key, url) {
      if (!multi) list.innerHTML = '';
      var li = document.createElement('li'); li.className = 'up-item'; li.draggable = multi; li.setAttribute('data-key', key);
      var img = document.createElement('img'); img.src = url; img.alt = '';
      var h = document.createElement('input'); h.type = 'hidden'; h.name = name; h.value = key;
      var tag = document.createElement('span'); tag.className = 'up-tag'; tag.textContent = 'Cover';
      var act = document.createElement('div'); act.className = 'up-act';
      [['up-l', '‹', 'Move left'], ['up-r', '›', 'Move right'], ['up-x', '✕', 'Remove']].forEach(function (d) {
        if (!multi && d[0] !== 'up-x') return;
        var b = document.createElement('button'); b.type = 'button'; b.className = d[0]; b.textContent = d[1]; b.title = d[2]; b.setAttribute('aria-label', d[2]); act.appendChild(b);
      });
      li.appendChild(img); li.appendChild(h); li.appendChild(tag); li.appendChild(act); list.appendChild(li); wire(li); refresh();
    }
    list.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return; var li = b.closest('.up-item');
      if (b.classList.contains('up-x')) li.remove();
      else if (b.classList.contains('up-l') && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      else if (b.classList.contains('up-r') && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      refresh();
    });
    async function send(files) {
      files = Array.prototype.slice.call(files).filter(function (f) { return /^image\//.test(f.type); });
      if (!files.length) { say('Please choose image files.', true); return; }
      if (!multi) files = files.slice(0, 1);
      root.classList.add('busy'); var okN = 0;
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        if (f.size > MAX) { say(f.name + ' is larger than 5 MB.', true); continue; }
        say('Uploading ' + (i + 1) + ' of ' + files.length + '…');
        try {
          var fd = new FormData(); fd.append('file', f);
          var r = await fetch('/api/upload', { method: 'POST', body: fd, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' });
          var j = await r.json().catch(function () { return {}; });
          if (!r.ok) throw new Error(j.error || 'Upload failed (' + r.status + ')');
          add(j.key, j.url || '/media/' + j.key); okN++;
        } catch (err) { say(err.message || 'Upload failed', true); }
      }
      root.classList.remove('busy'); if (okN) say(okN + ' image' + (okN > 1 ? 's' : '') + ' uploaded.');
      input.value = '';
    }
    input.addEventListener('change', function () { if (input.files.length) send(input.files); });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { if (dragEl) return; e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { if (dragEl) return; e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files.length) send(e.dataTransfer.files); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    refresh();
  }
  $$('.img-uploader').forEach(initUploader);

  /* ---- block submit while uploads are running ---- */
  $$('form').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if ($('.img-uploader.busy', f)) { e.preventDefault(); toast('Please wait for uploads to finish.'); }
    });
  });
})();
