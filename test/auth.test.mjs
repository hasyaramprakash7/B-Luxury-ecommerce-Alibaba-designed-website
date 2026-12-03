// Passwordless sign-in and guest checkout, against a local dev server.
// Usage: BASE_URL=http://localhost:8788 node test/auth.test.mjs
// Needs the local .dev.vars WhatsApp test values (WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN) and, for the
// hand-off test, wrangler's local state in .wrangler/state-int (override with PERSIST_TO).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import vm from 'node:vm';

const BASE = (process.env.BASE_URL || 'http://localhost:8788').replace(/\/$/, '');
const PERSIST = process.env.PERSIST_TO || '.wrangler/state-int';
const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
let pass = 0, fail = 0;
async function step(name, fn) {
  try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FAIL', name, '-', e.message); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

class Jar {
  c = new Map();
  absorb(res) {
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = sc.split(';');
      const i = pair.indexOf('='), k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      if (v === '' || attrs.some((a) => /max-age=0/i.test(a))) this.c.delete(k); else this.c.set(k, v);
    }
  }
  header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join('; '); }
}
async function req(jar, path, { method = 'GET', form, json, raw, headers = {}, follow = true } = {}) {
  const h = { 'user-agent': 'bluxury-auth-test', origin: BASE, ...headers };
  let body;
  if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
  if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
  if (raw !== undefined) { body = raw; h['content-type'] = 'application/json'; }
  let url = BASE + path;
  for (let hop = 0; hop < 6; hop++) {
    if (jar.c.size) h.cookie = jar.header(); else delete h.cookie;
    const res = await fetch(url, { method, headers: h, body, redirect: 'manual' });
    jar.absorb(res);
    const loc = res.headers.get('location');
    if (follow && res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url).toString(); method = 'GET'; body = undefined; delete h['content-type']; continue; }
    return { status: res.status, text: await res.text(), url, location: loc };
  }
  throw new Error('too many redirects');
}
function findForm(html, actionRe) {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const action = (m[1].match(/action="([^"]*)"/i) || [])[1] ?? '';
    if (!actionRe.test(action)) continue;
    const fields = {};
    for (const i of m[2].matchAll(/<input\b([^>]*)>/gi)) {
      const a = i[1], name = (a.match(/name="([^"]*)"/) || [])[1];
      if (!name) continue;
      const type = ((a.match(/type="([^"]*)"/) || [])[1] || 'text').toLowerCase();
      const value = (a.match(/value="([^"]*)"/) || [])[1] ?? '';
      if (type === 'checkbox') { if (/\bchecked\b/.test(a)) fields[name] = value || 'on'; }
      else if (type === 'radio') { if (/\bchecked\b/.test(a) || !(name in fields)) fields[name] = value; }
      else if (type !== 'submit' && type !== 'button') fields[name] = value.replace(/&amp;/g, '&');
    }
    for (const s of m[2].matchAll(/<select\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/select>/gi)) fields[s[1]] = '';
    for (const t of m[2].matchAll(/<textarea\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/textarea>/gi)) fields[t[1]] ??= t[2];
    return { action: action.replace(/&amp;/g, '&'), fields };
  }
  return null;
}
const sign = (body) => 'sha256=' + createHmac('sha256', vars.WHATSAPP_APP_SECRET).update(body).digest('hex');
const waBody = (from, text) => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: {
  messaging_product: 'whatsapp', contacts: [{ wa_id: from, profile: { name: 'Test Shopper' } }],
  messages: [{ from, id: 'wamid.' + randomBytes(6).toString('hex'), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] });
const wrangler = (...args) => execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args, '--local', '--persist-to', PERSIST], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

console.log('auth tests against', BASE);

/* ---------------------------------------------------------- in-app detection */
await step('in-app browser detection (inapp.js)', async () => {
  const ctx = { window: {}, globalThis: {} };
  ctx.globalThis = ctx.window;
  vm.runInNewContext(readFileSync('public/js/inapp.js', 'utf8'), ctx);
  const { detect, chromeIntent } = ctx.window.BLInApp;
  const cases = [
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36 Instagram 330.0.0.0', true, 'android', 'Instagram'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0]', true, 'ios', 'Facebook'],
    ['Mozilla/5.0 (Linux; Android 13; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0 Mobile Safari/537.36 LinkedInApp', true, 'android', 'LinkedIn'],
    ['Mozilla/5.0 (Linux; Android 12; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0 Mobile Safari/537.36 musical_ly_2023', true, 'android', 'TikTok'],
    ['Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0 Mobile Safari/537.36', true, 'android', null],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', true, 'ios', null],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36', false, 'android', null],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', false, 'ios', null],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0 Mobile/15E148', false, 'ios', null],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36', false, 'other', null],
  ];
  for (const [ua, inApp, os, app] of cases) {
    const r = detect(ua, false);
    assert(r.inApp === inApp && r.os === os && (!app || r.app === app), `wrong result for ${ua.slice(-40)}: ${JSON.stringify(r)}`);
  }
  assert(detect(cases[5][0], true).inApp === false, 'installed iPhone home-screen app counted as in-app');
  const it = chromeIntent({ host: 'shop.example', pathname: '/a/b', search: '?q=1', href: 'https://shop.example/a/b?q=1' });
  assert(it === 'intent://shop.example/a/b?q=1#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fshop.example%2Fa%2Fb%3Fq%3D1;end', 'bad intent url ' + it);
});

/* ------------------------------------------------------------- guest checkout */
const guest = new Jar();
const phoneDigits = '9198' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
let orderPath = '';
await step('guest checkout: buy without an account', async () => {
  const home = await req(guest, '/');
  const href = (home.text.match(/href="(\/p\/\d+[^"]*)"/) || [])[1];
  assert(href, 'no product on the home page');
  const pp = await req(guest, href.replace(/&amp;/g, '&'));
  const add = findForm(pp.text, /\/cart\/add/);
  assert(add, 'no add-to-cart form');
  if (!add.fields.qty) add.fields.qty = '1';
  const minQ = (pp.text.match(/name="qty"[^>]*min="(\d+)"/) || [])[1];
  if (minQ) add.fields.qty = minQ;
  await req(guest, add.action, { method: 'POST', form: add.fields });
  const cart = await req(guest, '/cart');
  const link = (cart.text.match(/href="(\/checkout\?[^"]*)"/) || [])[1];
  assert(link, 'no checkout link in the guest cart');
  const co = await req(guest, link.replace(/&amp;/g, '&'));
  assert(co.status === 200 && !/\/login/.test(new URL(co.url).pathname), `guest was sent to ${co.url}`);
  assert(/Checking out as a guest/.test(co.text), 'no guest notice on checkout');
  assert(!/name="a_save"/.test(co.text), 'guest sees "save to address book"');
  const f = findForm(co.text, /\/checkout/);
  Object.assign(f.fields, { a_full_name: 'Guest Tester', a_phone: '+' + phoneDigits, a_line1: '1 MG Road', a_city: 'Bengaluru', a_postal: '560001', a_country: 'India' });
  const bad = await req(guest, f.action, { method: 'POST', form: { ...f.fields, a_phone: '12' } });
  assert(bad.status === 400, `bad phone accepted (${bad.status})`);
  const o = await req(guest, f.action, { method: 'POST', form: f.fields });
  assert(o.status === 200 && /\/orders\/\d+/.test(o.url), `checkout ended at ${o.url} (${o.status})`);
  assert(guest.c.has('bl_guest_orders') && !guest.c.has('bl_session'), 'guest cookie missing or a session was created');
  orderPath = new URL(o.url).pathname;
  assert(/Save your orders/.test(o.text), 'no "save your orders" prompt');
});
await step('guest orders are private to that browser', async () => {
  const mine = await req(guest, '/orders');
  assert(mine.status === 200 && mine.text.includes(`href="${orderPath}"`), 'guest cannot see own order list');
  const other = new Jar();
  const r = await req(other, orderPath);
  assert(/\/login/.test(r.url), `another browser opened the guest order (${r.url})`);
  const forged = new Jar(); forged.c.set('bl_guest_orders', randomBytes(24).toString('base64url'));
  const r2 = await req(forged, orderPath);
  assert(r2.status === 404, `a wrong guest token opened the order (${r2.status})`);
});

/* ---------------------------------------------------------- WhatsApp sign-in */
let code = '';
await step('login page shows WhatsApp, hides unconfigured Google', async () => {
  const p = await req(new Jar(), '/login');
  assert(/data-wa-start/.test(p.text), 'no WhatsApp button');
  assert(!/\/auth\/google/.test(p.text) && /data-auth-soon="Google"/.test(p.text), 'Google button wrong without keys');
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const pa = await req(new Jar(), '/login', { headers: { 'user-agent': ANDROID } });
  const pi = await req(new Jar(), '/login', { headers: { 'user-agent': IPHONE } });
  assert((pa.text.match(/data-passkey-login/g) || []).length === 1 && /data-kind="fingerprint"[^>]*>[\s\S]{0,1200}?Continue with Fingerprint/.test(pa.text), 'Android does not get one Fingerprint button');
  assert((pi.text.match(/data-passkey-login/g) || []).length === 1 && /Continue with Face ID/.test(pi.text), 'iPhone does not get one Face ID button');
  const su = await req(new Jar(), '/signup');
  assert(/data-wa-start/.test(su.text) && /data-auth-soon="Google"/.test(su.text) && (su.text.match(/data-passkey-signup/g) || []).length === 1, 'sign-up page is missing one of the four ways');
  assert(/name="username"/.test(p.text) && /name="password"/.test(p.text) && !/<details class="auth-pw"/.test(p.text), 'password form not shown open');
});
await step('webhook verification handshake', async () => {
  const ok = await req(new Jar(), `/api/webhooks/whatsapp-auth?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(vars.WHATSAPP_VERIFY_TOKEN)}&hub.challenge=12345`);
  assert(ok.status === 200 && ok.text === '12345', `verify failed ${ok.status}`);
  const no = await req(new Jar(), '/api/webhooks/whatsapp-auth?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1');
  assert(no.status === 403, 'wrong verify token accepted');
});
await step('WhatsApp: start gives a code and a wa.me link', async () => {
  const r = await req(guest, '/auth/whatsapp/start', { method: 'POST', json: { next: '/orders' } });
  const j = JSON.parse(r.text);
  assert(r.status === 200 && /^BLX-\d{6}$/.test(j.code), 'bad start ' + r.text);
  assert(j.waUrl.startsWith('https://wa.me/' + vars.WHATSAPP_LOGIN_NUMBER + '?text=') && decodeURIComponent(j.waUrl).includes(j.code), 'bad waUrl');
  code = j.code;
  const p = JSON.parse((await req(guest, '/auth/whatsapp/poll?code=' + code)).text);
  assert(p.status === 'pending', 'not pending: ' + JSON.stringify(p));
});
await step('WhatsApp: unsigned or wrongly signed webhook is rejected', async () => {
  const body = waBody(phoneDigits, 'Sign in to B Luxury: ' + code);
  const r1 = await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: body, headers: { origin: 'https://graph.facebook.com' } });
  assert(r1.status === 401, `unsigned accepted (${r1.status})`);
  const r2 = await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: body, headers: { 'x-hub-signature-256': sign(body + ' ') } });
  assert(r2.status === 401, `bad signature accepted (${r2.status})`);
  const p = JSON.parse((await req(guest, '/auth/whatsapp/poll?code=' + code)).text);
  assert(p.status === 'pending', 'became verified without a valid signature');
});
await step('WhatsApp: signed message verifies; only the starting browser gets in, once', async () => {
  const body = waBody(phoneDigits, 'Sign in to B Luxury: ' + code + '\n\nSend this only if...');
  const r = await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: body, headers: { 'x-hub-signature-256': sign(body) } });
  assert(r.status === 200, `webhook ${r.status}`);
  const thief = JSON.parse((await req(new Jar(), '/auth/whatsapp/poll?code=' + code)).text);
  assert(thief.status === 'expired', 'another browser could poll the code: ' + JSON.stringify(thief));
  const p = JSON.parse((await req(guest, '/auth/whatsapp/poll?code=' + code)).text);
  assert(p.ok && p.redirect.startsWith('/orders'), 'poll did not sign in: ' + JSON.stringify(p));
  assert(guest.c.has('bl_session'), 'no session cookie');
  const again = JSON.parse((await req(guest, '/auth/whatsapp/poll?code=' + code)).text);
  assert(again.status === 'expired', 'code worked twice');
});
await step('WhatsApp: guest orders with that phone moved into the account', async () => {
  const mine = await req(guest, '/orders');
  assert(mine.status === 200 && mine.text.includes(`href="${orderPath}"`), 'order not in the account');
  assert(!/Save your orders/.test(mine.text), 'still shown as guest');
  const acct = await req(guest, '/account');
  assert(acct.text.includes('+' + phoneDigits) && /Set a password/.test(acct.text), 'account page does not show verified phone / set-password');
});
await step('WhatsApp: same phone again signs into the same account', async () => {
  const b = new Jar();
  const j = JSON.parse((await req(b, '/auth/whatsapp/start', { method: 'POST', json: {} })).text);
  const body = waBody(phoneDigits, j.code);
  await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: body, headers: { 'x-hub-signature-256': sign(body) } });
  const p = JSON.parse((await req(b, '/auth/whatsapp/poll?code=' + j.code)).text);
  assert(p.ok, 'second sign-in failed');
  const mine = await req(b, '/orders');
  assert(mine.text.includes(`href="${orderPath}"`), 'second sign-in opened a different account');
});

/* ------------------------------------------- adding a backup way in (link) */
await step('account: passkey-only warning, then add WhatsApp to the signed-in account', async () => {
  const a = new Jar();
  const run = Date.now().toString(36);
  const g = await req(a, '/signup');
  const csrf0 = (g.text.match(/name="_csrf"\s+value="([^"]*)"/) || [])[1] ?? '';
  await req(a, '/signup', { method: 'POST', form: { _csrf: csrf0, as: 'buyer', email: `link+${run}@example.com`, username: `link_${run}`, password: 'Passw0rd!' + run, country: 'India' } });
  assert(a.c.has('bl_session'), 'signup failed');
  // make it look like an account opened only by a passkey (no password, phone or Google)
  wrangler('d1', 'execute', 'DB', '--command', `UPDATE users SET password_hash = '!' WHERE username = 'link_${run}'`);
  let acct = await req(a, '/account');
  assert(/Add a backup way to sign in/.test(acct.text), 'no backup warning for a passkey-only account');
  assert(/data-mode="link"/.test(acct.text) && /data-wa-start/.test(acct.text) && /data-auth-soon="Google"/.test(acct.text), 'no Add WhatsApp / Add Google');
  const csrf = (acct.text.match(/<meta name="csrf" content="([^"]+)"/) || [])[1];
  // a phone that already opens another account is refused
  const taken = JSON.parse((await req(a, '/auth/whatsapp/start', { method: 'POST', json: { link: true }, headers: { 'x-csrf-token': csrf } })).text);
  const tb = waBody(phoneDigits, taken.code);
  await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: tb, headers: { 'x-hub-signature-256': sign(tb) } });
  const tp = JSON.parse((await req(a, '/auth/whatsapp/poll?code=' + taken.code)).text);
  assert(tp.status === 'error' && /another B Luxury account/.test(tp.error), 'linked a phone that belongs to someone else: ' + JSON.stringify(tp));
  // a new phone is added; the person stays the same account
  const phone2 = '9197' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const j = JSON.parse((await req(a, '/auth/whatsapp/start', { method: 'POST', json: { link: true }, headers: { 'x-csrf-token': csrf } })).text);
  assert(decodeURIComponent(j.waUrl).includes('Add this WhatsApp'), 'link message text missing');
  const body = waBody(phone2, j.code);
  await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: body, headers: { 'x-hub-signature-256': sign(body) } });
  const p = JSON.parse((await req(a, '/auth/whatsapp/poll?code=' + j.code)).text);
  assert(p.ok && p.redirect.startsWith('/account'), 'link poll failed: ' + JSON.stringify(p));
  acct = await req(a, '/account');
  assert(acct.text.includes('+' + phone2) && !/Add a backup way to sign in/.test(acct.text), 'phone not shown or warning still there');
  // that phone now signs into this same account
  const b = new Jar();
  const k = JSON.parse((await req(b, '/auth/whatsapp/start', { method: 'POST', json: {} })).text);
  const kb = waBody(phone2, k.code);
  await req(new Jar(), '/api/webhooks/whatsapp-auth', { method: 'POST', raw: kb, headers: { 'x-hub-signature-256': sign(kb) } });
  assert(JSON.parse((await req(b, '/auth/whatsapp/poll?code=' + k.code)).text).ok, 'linked phone cannot sign in');
  const bAcct = await req(b, '/account');
  assert(bAcct.text.includes(`@link_${run}`), 'linked phone opened a different account');
});
await step('Add Google needs the csrf token in the link', async () => {
  const r = await req(guest, '/auth/google?link=1&csrf=wrong', { follow: false });
  assert(r.status === 302 && !/accounts\.google\.com/.test(r.location || ''), 'link started without csrf');
});

/* ------------------------------------------------------------------ hand-off */
await step('hand-off token is single-use and bound to the browser', async () => {
  const out = wrangler('d1', 'execute', 'DB', '--json', '--command', `SELECT id FROM users WHERE verified_phone = '+${phoneDigits}'`);
  const uid = JSON.parse(out)[0].results[0].id;
  const t = randomBytes(24).toString('base64url'), nonce = randomBytes(18).toString('base64url');
  wrangler('kv', 'key', 'put', '--binding', 'KV', 'handoff:' + t, JSON.stringify({ userId: uid, returnTo: '/orders', nonce }));
  const wrong = new Jar(); wrong.c.set('bl_oa', 'not-the-nonce');
  const t2 = randomBytes(24).toString('base64url');
  wrangler('kv', 'key', 'put', '--binding', 'KV', 'handoff:' + t2, JSON.stringify({ userId: uid, returnTo: '/orders', nonce }));
  const r0 = await req(wrong, '/auth/handoff?t=' + t2, { follow: false });
  assert(!wrong.c.has('bl_session') && /\/login\?err=/.test(r0.location || ''), 'hand-off worked in another browser');
  const a = new Jar(); a.c.set('bl_oa', nonce);
  const r1 = await req(a, '/auth/handoff?t=' + t, { follow: false });
  assert(r1.status === 303 && r1.location === '/orders' && a.c.has('bl_session'), `hand-off failed (${r1.status} ${r1.location})`);
  const b = new Jar(); b.c.set('bl_oa', nonce);
  const r2 = await req(b, '/auth/handoff?t=' + t, { follow: false });
  assert(!b.c.has('bl_session') && /\/login\?err=/.test(r2.location || ''), 'hand-off token worked twice');
});

/* ---------------------------------------------------------- passkey endpoints */
await step('passkey: registration needs sign-in + CSRF; login options are issued', async () => {
  const r = await req(new Jar(), '/auth/passkey/register/options', { method: 'POST', json: {}, headers: { accept: 'application/json' } });
  assert(r.status === 401 || r.status === 302, `anonymous registration allowed (${r.status})`);
  const noCsrf = await req(guest, '/auth/passkey/register/options', { method: 'POST', json: {}, headers: { accept: 'application/json' } });
  assert(noCsrf.status === 403, `registration without CSRF allowed (${noCsrf.status})`);
  const acct = await req(guest, '/account');
  const csrf = (acct.text.match(/<meta name="csrf" content="([^"]+)"/) || [])[1];
  const ok = await req(guest, '/auth/passkey/register/options', { method: 'POST', json: {}, headers: { 'x-csrf-token': csrf } });
  const o = JSON.parse(ok.text);
  assert(ok.status === 200 && o.challenge && o.authenticatorSelection?.residentKey === 'required' && o.rp?.id === new URL(BASE).hostname, 'bad registration options ' + ok.text.slice(0, 200));
  const lo = JSON.parse((await req(new Jar(), '/auth/passkey/login/options', { method: 'POST', json: {} })).text);
  assert(lo.challengeId && lo.options?.challenge, 'no login options');
  const so = JSON.parse((await req(new Jar(), '/auth/passkey/signup/options', { method: 'POST', json: {} })).text);
  assert(so.challengeId && so.options?.authenticatorSelection?.residentKey === 'required' && so.options?.authenticatorSelection?.userVerification === 'required', 'bad sign-up options');
  const fake = await req(new Jar(), '/auth/passkey/signup/verify', { method: 'POST', json: { challengeId: so.challengeId, response: { id: 'x', response: {} } } });
  assert(fake.status === 400, `fake passkey created an account (${fake.status})`);
  const bad = await req(new Jar(), '/auth/passkey/login/verify', { method: 'POST', json: { challengeId: lo.challengeId, response: { id: 'nope', response: {} } } });
  assert(bad.status === 400, 'unknown passkey accepted');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
