/* Passwordless sign-in on the page: WhatsApp code + polling, passkeys (fingerprint / Face ID) for sign-in
   and for turning them on, and the one-time "Turn on fingerprint / Face ID" offer after signing in.
   No libraries; works on every page (it only acts when its elements or cookie are present). */
(function () {
  'use strict';
  var d = document;
  var $ = function (s, r) { return (r || d).querySelector(s); };
  var csrf = function () { var m = $('meta[name=csrf]'); return m ? m.content : ''; };
  var inApp = d.documentElement.classList.contains('in-app');
  var canPasskey = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create) && !inApp;

  /* inside a vendor app (/<store>/x/...), keep shared pages inside the store */
  var store = (location.pathname.match(/^\/([a-z0-9][a-z0-9-]*)\/x\//) || [])[1];
  var SHARED = /^\/(checkout|orders?|account|messages|wishlist|rfq|notifications|compare)(\/|$|\?)/;
  function skin(p) {
    if (!p || p.charAt(0) !== '/') return '/';
    if (store && SHARED.test(p)) return '/' + store + '/x' + p;
    if (store && (p === '/' || p.indexOf('/?') === 0)) return '/' + store + '/';
    return p;
  }

  function post(url, body) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf() }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.'); return j; }); });
  }

  /* base64url <-> ArrayBuffer */
  function b2a(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer;
  }
  function a2b(buf) {
    var u = new Uint8Array(buf), s = ''; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function credJSON(cred) {
    var r = cred.response, out = { id: cred.id, rawId: a2b(cred.rawId), type: cred.type, clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {}, response: { clientDataJSON: a2b(r.clientDataJSON) } };
    if (cred.authenticatorAttachment) out.authenticatorAttachment = cred.authenticatorAttachment;
    if (r.attestationObject) { out.response.attestationObject = a2b(r.attestationObject); out.response.transports = r.getTransports ? r.getTransports() : []; }
    if (r.authenticatorData) { out.response.authenticatorData = a2b(r.authenticatorData); out.response.signature = a2b(r.signature); if (r.userHandle) out.response.userHandle = a2b(r.userHandle); }
    return out;
  }

  /* ------------------------------------------------------------------ sign-in page */
  var box = $('[data-auth]');
  var err = $('[data-auth-err]');
  var next = box ? box.getAttribute('data-next') || '' : '';
  function showErr(m) { if (!err) return; err.textContent = m || ''; err.hidden = !m; }

  if (box) {
    /* OAuth links: tell the server which sign-in page to come back to on an error */
    d.querySelectorAll('[data-auth-link]').forEach(function (a) {
      a.href += (a.href.indexOf('?') < 0 ? '?' : '&') + 'back=' + encodeURIComponent(location.pathname);
    });

    /* WhatsApp / Google before their keys are set: say so instead of failing */
    d.querySelectorAll('[data-auth-soon]').forEach(function (b) {
      b.addEventListener('click', function () {
        showErr(b.getAttribute('data-auth-soon') + ' sign-in is coming soon. For now use Fingerprint, Face ID or your password.');
      });
    });

    /* Fingerprint and Face ID: both are passkeys; the phone shows whichever lock it has */
    var signup = box.getAttribute('data-mode') === 'signup';
    var noPk = 'This browser cannot use fingerprint or Face ID. Open the page in Chrome or Safari, or choose another way.';
    function pkLogin() {
      return post('/auth/passkey/login/options').then(function (o) {
        var opt = o.options;
        opt.challenge = b2a(opt.challenge);
        (opt.allowCredentials || []).forEach(function (c) { c.id = b2a(c.id); });
        return navigator.credentials.get({ publicKey: opt }).then(function (cred) {
          return post('/auth/passkey/login/verify', { challengeId: o.challengeId, response: credJSON(cred), next: next });
        });
      });
    }
    function pkSignup(kind) {
      return post('/auth/passkey/signup/options').then(function (o) {
        var opt = o.options;
        opt.challenge = b2a(opt.challenge);
        opt.user.id = b2a(opt.user.id);
        return navigator.credentials.create({ publicKey: opt }).then(function (cred) {
          return post('/auth/passkey/signup/verify', { challengeId: o.challengeId, response: credJSON(cred), next: next, kind: kind });
        });
      });
    }
    d.querySelectorAll('[data-passkey-login],[data-passkey-signup]').forEach(function (b) {
      b.addEventListener('click', function () {
        showErr('');
        if (!canPasskey) { showErr(noPk); return; }
        var all = d.querySelectorAll('[data-passkey-login],[data-passkey-signup]');
        all.forEach(function (x) { x.disabled = true; });
        (signup ? pkSignup(b.getAttribute('data-kind')) : pkLogin())
          .then(function (j) { location.href = skin(j.redirect); })
          .catch(function (e) {
            if (e && e.name === 'NotAllowedError') showErr(signup ? 'Cancelled. Tap again when you are ready, or choose another way.'
              : 'Cancelled, or no fingerprint / Face ID is saved for B Luxury on this device yet. New here? Create an account with it first.');
            else if (e && e.name === 'InvalidStateError') showErr('This device already has a B Luxury account. Go to Sign in and tap Fingerprint or Face ID.');
            else showErr(e && e.message ? e.message : 'Something went wrong. Please try again.');
          })
          .then(function () { all.forEach(function (x) { x.disabled = false; }); });
      });
    });

    var waBtn = $('[data-wa-start]'), waBox = $('[data-wa-box]'), timer = null, pollNow = null;
    function stopPoll() { if (timer) clearTimeout(timer); timer = null; }
    if (waBtn && waBox) {
      var status = $('[data-wa-status]', waBox);
      var startWA = function () {
        showErr(''); waBtn.disabled = true; stopPoll();
        post('/auth/whatsapp/start', { next: next, link: box.getAttribute('data-mode') === 'link' }).then(function (j) {
          $('[data-wa-code]', waBox).textContent = j.code;
          $('[data-wa-open]', waBox).href = j.waUrl;
          status.textContent = 'Waiting for your message...';
          waBox.hidden = false; waBtn.hidden = true;
          var until = Date.now() + (j.expiresIn || 300) * 1000;
          var poll = function () {
            if (Date.now() > until) { status.textContent = 'The code expired. Tap Cancel and try again.'; return; }
            fetch('/auth/whatsapp/poll?code=' + encodeURIComponent(j.code), { credentials: 'same-origin', cache: 'no-store' })
              .then(function (r) { return r.json(); })
              .then(function (p) {
                if (p.status === 'ok') { status.textContent = 'Verified. Signing you in...'; location.href = skin(p.redirect); return; }
                if (p.status === 'error') { status.textContent = p.error || 'Sign-in failed.'; return; }
                if (p.status === 'expired') { status.textContent = 'The code expired. Tap Cancel and try again.'; return; }
                timer = setTimeout(poll, 2000);
              })
              .catch(function () { timer = setTimeout(poll, 4000); });
          };
          pollNow = poll;
          timer = setTimeout(poll, 2000);
        }).catch(function (e) { showErr(e.message); }).then(function () { waBtn.disabled = false; });
      };
      waBtn.addEventListener('click', startWA);
      $('[data-wa-cancel]', waBox).addEventListener('click', function () { stopPoll(); waBox.hidden = true; waBtn.hidden = false; });
      /* the code is checked again when the person comes back from WhatsApp */
      d.addEventListener('visibilitychange', function () { if (!d.hidden && timer && pollNow) { clearTimeout(timer); timer = setTimeout(pollNow, 0); } });
      if (/[?&]wa=1(&|$)/.test(location.search)) startWA();
    }
  }

  /* ------------------------------------------------------ turning a passkey on */
  function register() {
    return post('/auth/passkey/register/options').then(function (opt) {
      opt.challenge = b2a(opt.challenge);
      opt.user.id = b2a(opt.user.id);
      (opt.excludeCredentials || []).forEach(function (c) { c.id = b2a(c.id); });
      return navigator.credentials.create({ publicKey: opt });
    }).then(function (cred) { return post('/auth/passkey/register/verify', { response: credJSON(cred) }); });
  }
  function clearOffer() { d.cookie = 'bl_pk_offer=; Max-Age=0; path=/'; }

  d.querySelectorAll('[data-passkey-add]').forEach(function (b) {
    if (!canPasskey) { b.disabled = true; b.title = 'This browser cannot use passkeys'; return; }
    b.addEventListener('click', function () {
      b.disabled = true;
      register().then(function () { location.reload(); })
        .catch(function (e) { alert(e && e.name === 'NotAllowedError' ? 'Cancelled.' : (e && e.name === 'InvalidStateError' ? 'This device already has a passkey here.' : e.message)); })
        .then(function () { b.disabled = false; });
    });
  });

  /* one-time offer right after a WhatsApp / Google / LinkedIn sign-in */
  if (/(^|;\s*)bl_pk_offer=1/.test(d.cookie) && csrf()) {
    if (!canPasskey) { clearOffer(); return; }
    var go = function () {
      var bar = d.createElement('div'); bar.className = 'pk-offer'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Faster sign-in');
      var t = d.createElement('span'); t.textContent = 'Sign in faster next time with your fingerprint or Face ID.';
      var yes = d.createElement('button'); yes.type = 'button'; yes.className = 'btn btn-gold btn-sm'; yes.textContent = 'Turn on';
      var no = d.createElement('button'); no.type = 'button'; no.className = 'btn btn-sm'; no.textContent = 'Not now';
      bar.appendChild(t); bar.appendChild(yes); bar.appendChild(no); d.body.appendChild(bar);
      no.addEventListener('click', function () { clearOffer(); bar.remove(); });
      yes.addEventListener('click', function () {
        yes.disabled = true;
        register().then(function () { clearOffer(); t.textContent = 'Done. Next time, tap "Sign in with fingerprint / Face ID".'; yes.remove(); no.textContent = 'Close'; })
          .catch(function (e) { yes.disabled = false; if (e && e.name !== 'NotAllowedError') t.textContent = e.message; });
      });
    };
    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', go); else go();
  }
})();
