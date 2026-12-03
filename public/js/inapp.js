/* In-app browser breakout (Instagram, Facebook, Messenger, LinkedIn, TikTok and other app WebViews).
   Inside those, Google sign-in is blocked and apps cannot be installed, so the page shows a slim,
   dismissible bar: on Android a gold "Open in Chrome" button (opens this exact page in Chrome when
   tapped, never automatically), on iPhone a one-line "Open in Safari" tip. <html> gets the class
   "in-app" so sign-in buttons that cannot work there (Google, LinkedIn) are hidden.
   Loaded in <head> (tiny, no dependencies) so the class is set before the page is drawn. */
(function (w, d) {
  'use strict';
  var APPS = /(Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|LinkedInApp|musical_ly|BytedanceWebview|Snapchat|Line\/|Twitter)/i;
  function detect(ua, standalone) {
    ua = ua || '';
    var ios = /iPhone|iPad|iPod/i.test(ua), android = /Android/i.test(ua);
    var app = (ua.match(APPS) || [])[1] || '';
    var inApp = !!app ||
      (android && /; wv\)/.test(ua)) ||
      (ios && !standalone && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua));
    var name = /Instagram/i.test(app) ? 'Instagram' : /FB|Messenger/i.test(app) ? 'Facebook' : /LinkedIn/i.test(app) ? 'LinkedIn' : /musical_ly|Bytedance/i.test(app) ? 'TikTok' : app ? app.replace('/', '') : 'this app';
    return { inApp: inApp, os: android ? 'android' : ios ? 'ios' : 'other', app: name };
  }
  function chromeIntent(loc) {
    var clean = loc.host + loc.pathname + loc.search;
    return 'intent://' + clean + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(loc.href) + ';end';
  }
  w.BLInApp = { detect: detect, chromeIntent: chromeIntent };
  if (!d || !d.documentElement) return; // test environment

  var info = detect(navigator.userAgent, navigator.standalone === true);
  w.BLInApp.info = info;
  if (!info.inApp) return;
  d.documentElement.classList.add('in-app');

  function bar() {
    try { if (sessionStorage.getItem('bl_inapp_x')) return; } catch (e) { /* storage blocked */ }
    if (d.getElementById('inapp-bar')) return;
    var b = d.createElement('div');
    b.id = 'inapp-bar'; b.className = 'inapp-bar'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Open in your browser');
    var t = d.createElement('span'); t.className = 'inapp-txt';
    if (info.os === 'android') {
      t.textContent = 'You are in ' + info.app + '. Open in Chrome to install the app and sign in with Google.';
      var a = d.createElement('a'); a.className = 'inapp-btn'; a.href = chromeIntent(location); a.textContent = 'Open in Chrome';
      b.appendChild(t); b.appendChild(a);
    } else if (info.os === 'ios') {
      t.innerHTML = 'Tap <b>&#8226;&#8226;&#8226;</b> → <b>Open in Safari</b> to install the app and sign in with Google.';
      b.appendChild(t);
    } else {
      t.textContent = 'Open this page in your browser to install the app and sign in with Google.';
      b.appendChild(t);
    }
    var x = d.createElement('button'); x.type = 'button'; x.className = 'inapp-x'; x.setAttribute('aria-label', 'Dismiss'); x.textContent = '×';
    x.addEventListener('click', function () { b.remove(); try { sessionStorage.setItem('bl_inapp_x', '1'); } catch (e) { /* ignore */ } });
    b.appendChild(x);
    d.body.insertBefore(b, d.body.firstChild);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', bar); else bar();
})(typeof window !== 'undefined' ? window : globalThis, typeof document !== 'undefined' ? document : null);
