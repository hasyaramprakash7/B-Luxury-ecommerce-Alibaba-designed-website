// Passwordless sign-in: WhatsApp (inbound code), Google, LinkedIn, passkeys, and the hand-off that carries a
// sign-in finished on the main address over to the vendor-app address. Password sign-in stays in auth.ts.
//
// Rules: a session is created only after a provider proved who the person is; a sign-in that was started
// in one browser can only finish in that same browser (a random cookie is checked at the end).
import { Hono, type Context } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import {
  generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { AppEnv, Env } from '../types';
import { randomToken, timingSafeEqual } from '../lib/auth';
import { requireUser, csrfCheck, verifyCsrf, appStore, pickStore, loadSession, otherAppSession } from '../lib/session';
import { appsOrigin } from '../lib/appsurl';
import {
  findOrCreate, linkGuestOrders, signIn, bindBrowser, boundBrowser, createHandoff, consumeHandoff,
  mainOrigin, isAppsHost, safeReturn, uname, NO_PASSWORD, linkIdentity, type Provider,
} from '../lib/identity';

type C = Context<AppEnv>;
const app = new Hono<AppEnv>();

const ip = (c: C) => c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'local';
const addMsg = (path: string, msg?: string) => (msg ? path + (path.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(msg) : path);
/** The sign-in page to send people back to on an error: the store's own one inside a vendor app. */
const loginPath = (back: unknown) => (typeof back === 'string' && /^\/([a-z0-9][a-z0-9-]{0,60}\/x\/)?login$/.test(back) ? back : '/login');
const loginErr = (back: string, next: string, err: string) =>
  back + '?err=' + encodeURIComponent(err) + (next && next !== '/' ? '&next=' + encodeURIComponent(next) : '');

/** Simple fixed-window limit in KV. Returns true when over the limit. */
async function limited(env: Env, key: string, max: number, windowSec: number): Promise<boolean> {
  const n = parseInt((await env.KV.get(key)) || '0', 10);
  if (n >= max) return true;
  await env.KV.put(key, String(n + 1), { expirationTtl: windowSec });
  return false;
}

/** Setup check for /health: says what kind of value each key holds, never the value. */
export function signinStatus(env: Env) {
  const id = (env.GOOGLE_CLIENT_ID || '').trim(), sec = (env.GOOGLE_CLIENT_SECRET || '').trim();
  const google = !id || !sec ? 'missing'
    : /^[\w-]+\.apps\.googleusercontent\.com$/.test(id) ? (sec.startsWith('GOCSPX-') ? 'ok' : 'secret-has-unexpected-format')
    : id.startsWith('GOCSPX-') ? 'client-id-slot-holds-the-secret'
    : /googleusercontent/.test(id) ? 'client-id-has-extra-characters'
    : 'client-id-wrong-format';
  const wa = env.WHATSAPP_LOGIN_NUMBER && env.WHATSAPP_APP_SECRET ? 'ok' : 'missing';
  return { google, whatsapp: wa, linkedin: env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET ? 'ok' : 'missing' };
}

/** Which sign-in methods are switched on (used by the login page). */
export function providers(env: Env) {
  return {
    // the client ID goes into a public link, so refuse anything that is not a real Google client ID
    // (for example the secret pasted into the wrong slot)
    google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && /^[\w-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID.trim())),
    linkedin: !!(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET),
    whatsapp: !!(env.WHATSAPP_LOGIN_NUMBER && env.WHATSAPP_APP_SECRET),
  };
}

/* ====================================================================== WhatsApp
   1. The browser asks for a code (POST /auth/whatsapp/start) and opens WhatsApp with "BLX-123456" typed in.
   2. The person sends it. Meta calls our webhook; the sender's number is proven by WhatsApp itself.
   3. The browser polls; once verified, it gets the session. Nothing is ever sent back on WhatsApp (₹0). */
const WA_TTL = 5 * 60 * 1000;
const WA_CODE = /^BLX-\d{6}$/;

app.post('/auth/whatsapp/start', async (c) => {
  const env = c.env;
  if (!providers(env).whatsapp) return c.json({ error: 'WhatsApp sign-in is not set up yet.' }, 404);
  if (c.var.user && !(await verifyCsrf(c))) return c.json({ error: 'Invalid CSRF token' }, 403);
  if (await limited(env, 'rl:wa:' + ip(c), 12, 600)) return c.json({ error: 'Too many attempts. Please wait a few minutes.' }, 429);
  let body: { next?: unknown; link?: unknown } = {};
  try { body = await c.req.json(); } catch { /* empty body is fine */ }
  // signed in + link: add this WhatsApp number to the current account instead of signing in
  const linkUser = body.link === true && c.var.user ? c.var.user.id : null;
  const next = linkUser ? '/account' : safeReturn(body.next, '/');
  const db = env.DB;
  await db.prepare('DELETE FROM wa_logins WHERE expires_at < ?').bind(Date.now() - 3600_000).run();
  const nonce = bindBrowser(c, 'bl_wa');
  for (let i = 0; i < 5; i++) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
    const code = 'BLX-' + String(n).padStart(6, '0');
    const r = await db.prepare('INSERT OR IGNORE INTO wa_logins (code, nonce, next, ip, expires_at, link_user) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(code, nonce, next, ip(c), Date.now() + WA_TTL, linkUser).run();
    if (!r.meta.changes) continue;
    const text = `${linkUser ? 'Add this WhatsApp to my B Luxury account' : 'Sign in to B Luxury'}: ${code}\n\nSend this only if you are signing in yourself. Never send a code someone else gave you.`;
    const waUrl = `https://wa.me/${env.WHATSAPP_LOGIN_NUMBER!.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
    return c.json({ code, waUrl, expiresIn: WA_TTL / 1000 }, 200, { 'Cache-Control': 'no-store' });
  }
  return c.json({ error: 'Please try again.' }, 503);
});

app.get('/auth/whatsapp/poll', async (c) => {
  const code = (c.req.query('code') || '').toUpperCase();
  const h = { 'Cache-Control': 'no-store' };
  if (!WA_CODE.test(code)) return c.json({ status: 'expired' }, 400, h);
  const row = await c.env.DB.prepare('SELECT * FROM wa_logins WHERE code = ?').bind(code)
    .first<{ code: string; nonce: string; next: string | null; status: string; user_id: number | null; note: string | null; expires_at: number; link_user: number | null }>();
  const mine = row && timingSafeEqual(getCookie(c, 'bl_wa') || '', row.nonce);
  if (!row || !mine || row.expires_at < Date.now()) return c.json({ status: 'expired' }, 200, h);
  if (row.status === 'pending') return c.json({ status: 'pending' }, 200, h);
  // single use: whoever deletes the row first finishes the sign-in
  const del = await c.env.DB.prepare('DELETE FROM wa_logins WHERE code = ? AND status = ?').bind(code, row.status).run();
  if (!del.meta.changes) return c.json({ status: 'expired' }, 200, h);
  deleteCookie(c, 'bl_wa', { path: '/' });
  if (row.status !== 'verified' || !row.user_id) return c.json({ status: 'error', error: row.note || 'Sign-in failed.' }, 200, h);
  if (row.link_user) {
    // linking: the person stays signed in as they are; nothing changes if the session is someone else's
    if (c.var.user?.id !== row.link_user) return c.json({ status: 'error', error: 'Please sign in again and retry.' }, 200, h);
    return c.json({ ok: true, status: 'ok', redirect: addMsg('/account', row.note || undefined) }, 200, h);
  }
  await signIn(c, row.user_id, true);
  return c.json({ ok: true, status: 'ok', redirect: addMsg(safeReturn(row.next, '/'), row.note || undefined) }, 200, h);
});

/** Meta's one-time check when the webhook URL is saved. */
app.get('/api/webhooks/whatsapp-auth', (c) => {
  const q = c.req.query();
  const tok = c.env.WHATSAPP_VERIFY_TOKEN || '';
  if (q['hub.mode'] === 'subscribe' && tok && timingSafeEqual(q['hub.verify_token'] || '', tok)) return c.text(q['hub.challenge'] || '');
  return c.text('Forbidden', 403);
});

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

app.post('/api/webhooks/whatsapp-auth', async (c) => {
  const env = c.env;
  const secret = env.WHATSAPP_APP_SECRET;
  if (!secret) return c.text('Not configured', 503);
  const raw = await c.req.text();
  if (raw.length > 256_000) return c.text('Too large', 413);
  const got = (c.req.header('x-hub-signature-256') || '').replace(/^sha256=/, '');
  if (!got || !timingSafeEqual(got, await hmacHex(secret, raw))) return c.text('Bad signature', 401);
  let data: any;
  try { data = JSON.parse(raw); } catch { return c.text('ok'); }
  for (const entry of Array.isArray(data?.entry) ? data.entry : []) {
    for (const ch of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = ch?.value ?? {};
      const names = new Map<string, string>();
      for (const ct of Array.isArray(v.contacts) ? v.contacts : []) if (ct?.wa_id) names.set(String(ct.wa_id), String(ct?.profile?.name ?? ''));
      for (const m of Array.isArray(v.messages) ? v.messages : []) {
        if (m?.type !== 'text' || typeof m?.from !== 'string') continue;
        const hit = /BLX-?(\d{6})/i.exec(String(m?.text?.body ?? ''));
        const from = m.from.replace(/\D/g, '');
        if (!hit || from.length < 8 || from.length > 15) continue;
        await verifyWhatsApp(env, 'BLX-' + hit[1], '+' + from, names.get(m.from) || null);
      }
    }
  }
  return c.text('ok'); // always 200 so Meta does not retry
});

/** The webhook proved `phone` sent `code`: mark that pending sign-in as verified (or failed). */
export async function verifyWhatsApp(env: Env, code: string, phone: string, name: string | null): Promise<void> {
  const db = env.DB;
  const row = await db.prepare(`SELECT code, link_user FROM wa_logins WHERE code = ? AND status = 'pending' AND expires_at > ?`).bind(code, Date.now()).first<{ code: string; link_user: number | null }>();
  if (!row) return;
  if (row.link_user) {
    const l = await linkIdentity(env, row.link_user, 'whatsapp', phone, { phone });
    if ('error' in l) await db.prepare(`UPDATE wa_logins SET status = 'error', note = ? WHERE code = ? AND status = 'pending'`).bind(l.error, code).run();
    else await db.prepare(`UPDATE wa_logins SET status = 'verified', user_id = ?, note = ? WHERE code = ? AND status = 'pending'`).bind(row.link_user, l.note, code).run();
    return;
  }
  const r = await findOrCreate(env, 'whatsapp', phone, { phone, name });
  if ('error' in r) {
    await db.prepare(`UPDATE wa_logins SET status = 'error', note = ? WHERE code = ? AND status = 'pending'`).bind(r.error, code).run();
    return;
  }
  // a WhatsApp identity found through an account means that account now has this verified phone too
  try { await db.prepare('UPDATE users SET verified_phone = ? WHERE id = ? AND verified_phone IS NULL').bind(phone, r.userId).run(); } catch { /* phone already on another account */ }
  const moved = await linkGuestOrders(env, r.userId, phone);
  const note = moved ? `Welcome! ${moved} guest order${moved > 1 ? 's were' : ' was'} added to your account.` : (r.created ? 'Welcome to B Luxury!' : '');
  await db.prepare(`UPDATE wa_logins SET status = 'verified', user_id = ?, note = ? WHERE code = ? AND status = 'pending'`).bind(r.userId, note || null, code).run();
}

/* ====================================================================== Google / LinkedIn
   One redirect address per provider, always on the main address. A sign-in started inside a vendor app
   comes back to the main address and is handed over with a 60-second single-use token. */
interface OAuthState { p: Provider; origin: string; next: string; back: string; nonce: string; verifier?: string; link?: number; store?: string }

const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}
function jwtPayload(jwt: string): any {
  const p = jwt.split('.')[1] || '';
  const s = atob(p.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (p.length % 4)) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (ch) => ch.charCodeAt(0))));
}

/** Where Google / LinkedIn send people back. A sign-in started in a vendor app returns to the vendor-app
 *  address: on phones with the main B Luxury app installed, a link to the main address would open that app
 *  instead of the vendor app. Everything else returns to the main address. */
function callbackBase(url: string): string {
  const u = new URL(url);
  return isAppsHost(u.host) ? u.origin : mainOrigin(url);
}

/* The vendor-app address sends "/", "/account", "/login" and other marketplace paths on to the main address
   unless the page before was a vendor page. Coming back from Google the page before is Google, so the return
   path must already be inside the vendor's app (/<slug>/...), or the main B Luxury app opens instead. */
const NOT_STORE = new Set(['search', 'p', 'product', 'products', 'categories', 'category', 'c', 'stores', 'store', 'help', 'apps',
  'dropshipping', 'deals', 'about', 'seller', 'admin', 'auth', 'api', 'privacy', 'terms', 'css', 'js', 'img', 'static']);
const SHARED_PAGES = new Set(['cart', 'checkout', 'order', 'orders', 'account', 'messages', 'wishlist', 'rfq', 'login', 'signup', 'logout', 'notifications', 'compare']);
const slugOf = (path: string) => {
  const s = /^\/([a-z0-9][a-z0-9-]{0,60})\//.exec(path)?.[1] || '';
  return s && !NOT_STORE.has(s) && !SHARED_PAGES.has(s) ? s : '';
};
/** The vendor whose app this sign-in started in (vendor-app address only): from the sign-in page, else the referring page. */
function storeOf(c: C): string {
  const here = new URL(c.req.url);
  if (!isAppsHost(here.host)) return '';
  let s = slugOf(c.req.query('back') || '');
  if (!s) { try { const r = new URL(c.req.header('referer') || ''); if (r.host === here.host) s = slugOf(r.pathname); } catch { /* none */ } }
  return s;
}
/** A same-site path kept inside the vendor's app. */
export function inStore(path: string, store: string): string {
  if (!store || path.startsWith('/' + store + '/')) return path;
  if (path === '/' || path.startsWith('/?')) return '/' + store + '/';
  const seg = path.split(/[/?#]/)[1] || '';
  if (SHARED_PAGES.has(seg)) return '/' + store + '/x' + path;
  return slugOf(path) ? path : '/' + store + '/';
}

async function startOAuth(c: C, p: Provider) {
  const env = c.env, on = providers(env);
  const store = (await appStore(c)) || storeOf(c);
  const back = store ? `/${store}/x/login` : loginPath(c.req.query('back'));
  const next = inStore(safeReturn(c.req.query('next'), '/'), store);
  if (!(p === 'google' ? on.google : on.linkedin)) return c.redirect(loginErr(back, next, 'This sign-in option is not available.'), 302);
  const origin = new URL(c.req.url).origin;
  const state = randomToken(24);
  const st: OAuthState = { p, origin, next, back, nonce: bindBrowser(c, 'bl_oa'), store: store || undefined };
  // "Add Google" from Account: needs the session's csrf token in the link, so another site cannot start it
  if (c.req.query('link') === '1') {
    const u = c.var.user;
    if (!u || !timingSafeEqual(c.req.query('csrf') || '', c.var.csrf || '')) return c.redirect('/account?err=' + encodeURIComponent('Please try again.'), 302);
    st.link = u.id; st.next = st.back = inStore('/account', store);
  }
  const redirect = callbackBase(c.req.url) + `/auth/${p}/callback`;
  let url: string;
  if (p === 'google') {
    const k = await pkce();
    st.verifier = k.verifier;
    url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
      state, code_challenge: k.challenge, code_challenge_method: 'S256', prompt: 'select_account',
    });
  } else {
    url = 'https://www.linkedin.com/oauth/v2/authorization?' + new URLSearchParams({
      response_type: 'code', client_id: env.LINKEDIN_CLIENT_ID!, redirect_uri: redirect, state, scope: 'openid profile email',
    });
  }
  await env.KV.put('oauth:' + state, JSON.stringify(st), { expirationTtl: 600 });
  c.header('Cache-Control', 'no-store');
  return c.redirect(url, 302);
}

/** Exchanges the code; returns the verified identity or an error message. */
async function exchange(c: C, p: Provider, code: string, st: OAuthState):
  Promise<{ sub: string; email?: string; verified: boolean; name?: string } | { error: string }> {
  const env = c.env;
  const redirect = callbackBase(c.req.url) + `/auth/${p}/callback`;
  try {
    if (p === 'google') {
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: st.verifier || '' }),
      });
      const t = await r.json<any>();
      if (!r.ok || !t.id_token) return { error: 'Google sign-in failed. Please try again.' };
      // the id_token came straight from Google over TLS in exchange for our secret, so its claims are trusted
      const j = jwtPayload(t.id_token);
      const iss = j.iss === 'https://accounts.google.com' || j.iss === 'accounts.google.com';
      if (!iss || j.aud !== env.GOOGLE_CLIENT_ID || !(j.exp * 1000 > Date.now()) || !j.sub) return { error: 'Google sign-in could not be verified.' };
      return { sub: String(j.sub), email: j.email, verified: j.email_verified === true || j.email_verified === 'true', name: j.name };
    }
    const r = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: env.LINKEDIN_CLIENT_ID!, client_secret: env.LINKEDIN_CLIENT_SECRET! }),
    });
    const t = await r.json<any>();
    if (!r.ok || !t.access_token) return { error: 'LinkedIn sign-in failed. Please try again.' };
    const u = await fetch('https://api.linkedin.com/v2/userinfo', { headers: { authorization: 'Bearer ' + t.access_token } });
    const j = await u.json<any>();
    if (!u.ok || !j.sub) return { error: 'LinkedIn sign-in could not be verified.' };
    return { sub: String(j.sub), email: j.email, verified: j.email_verified === true || j.email_verified === 'true', name: j.name };
  } catch {
    return { error: 'The sign-in service did not answer. Please try again.' };
  }
}

async function finishOAuth(c: C, p: Provider) {
  const env = c.env;
  const state = c.req.query('state') || '';
  const raw = /^[\w-]{20,64}$/.test(state) ? await env.KV.get('oauth:' + state) : null;
  if (raw) await env.KV.delete('oauth:' + state);
  const st: OAuthState | null = raw ? JSON.parse(raw) : null;
  const main = mainOrigin(c.req.url);
  // only ever send people back to our own two addresses
  const okOrigin = (o: string) => o === main || o === appsOrigin(main) || o === new URL(c.req.url).origin;
  if (!st || st.p !== p || !okOrigin(st.origin)) return c.redirect('/login?err=' + encodeURIComponent('Sign-in expired. Please try again.'), 302);
  const fail = (msg: string) => c.redirect(st.origin + loginErr(st.back, st.next, msg), 302);
  if (st.store) pickStore(c, st.store); // sign in to the vendor app it started in, not every vendor app
  const code = c.req.query('code');
  if (!code) return fail(c.req.query('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Sign-in failed. Please try again.');
  const id = await exchange(c, p, code, st);
  if ('error' in id) return fail(id.error);
  if (st.link) {
    if (st.origin === new URL(c.req.url).origin && ((await loadSession(c))?.uid !== st.link || !boundBrowser(c, 'bl_oa', st.nonce))) return fail('Please try again from your account page.');
    const l = await linkIdentity(env, st.link, p, id.sub, { email: id.email, emailVerified: id.verified });
    return c.redirect(st.origin + ('error' in l ? st.back + '?err=' + encodeURIComponent(l.error) : addMsg(st.back, l.note)), 303);
  }
  const r = await findOrCreate(env, p, id.sub, { email: id.email, emailVerified: id.verified, name: id.name });
  if ('error' in r) return fail(r.error);

  if (st.origin === new URL(c.req.url).origin) {
    if (!boundBrowser(c, 'bl_oa', st.nonce)) return fail('Please finish signing in on the same browser you started in.');
    await signIn(c, r.userId, true);
    return c.redirect(addMsg(st.next, r.note), 303);
  }
  // started in a vendor app (other address): hand the sign-in over; the browser check happens there
  const t = await createHandoff(env, { userId: r.userId, returnTo: st.next, nonce: st.nonce, offer: true, note: r.note });
  return c.redirect(st.origin + '/auth/handoff?t=' + encodeURIComponent(t) + '&back=' + encodeURIComponent(st.back), 302);
}

app.get('/auth/google', (c) => startOAuth(c, 'google'));
app.get('/auth/linkedin', (c) => startOAuth(c, 'linkedin'));
app.get('/auth/google/callback', (c) => finishOAuth(c, 'google'));
app.get('/auth/linkedin/callback', (c) => finishOAuth(c, 'linkedin'));

app.get('/auth/handoff', async (c) => {
  const back = loginPath(c.req.query('back'));
  const d = await consumeHandoff(c.env, c.req.query('t') || '');
  if (!d) return c.redirect(back + '?err=' + encodeURIComponent('Sign-in link expired. Please try again.'), 302);
  if (!boundBrowser(c, 'bl_oa', d.nonce)) return c.redirect(back + '?err=' + encodeURIComponent('Please finish signing in on the same browser you started in.'), 302);
  const hs = slugOf(safeReturn(d.returnTo, '/'));
  if (hs) pickStore(c, hs);
  await signIn(c, d.userId, !!d.offer);
  c.header('Cache-Control', 'no-store');
  return c.redirect(addMsg(safeReturn(d.returnTo, '/'), d.note), 303);
});

/* ------------------------------------------------ one tap into another store's app
   Each vendor app has its own sign-in. When this phone is already signed in to a different store's app,
   that store's sign-in page offers "Continue as <name>": one tap, no Google / WhatsApp round trip. */
export async function otherAccount(c: C): Promise<{ uid: number; name: string } | null> {
  const s = await otherAppSession(c);
  if (!s) return null;
  const u = await c.env.DB.prepare(`SELECT id, role, COALESCE(NULLIF(full_name, ''), username) AS name, COALESCE(status,'active') AS status FROM users WHERE id = ?`)
    .bind(s.uid).first<{ id: number; role: string; name: string; status: string }>();
  if (!u || u.status !== 'active' || u.role === 'admin') return null;
  const rev = parseInt((await c.env.KV.get('revoke:' + u.id)) || '0', 10);
  if (rev && s.created <= rev) return null;
  return { uid: u.id, name: u.name };
}

app.post('/auth/continue', async (c) => {
  const o = c.req.header('origin');
  if (o && o !== new URL(c.req.url).origin) return c.text('Forbidden', 403);
  const store = await appStore(c);
  if (!store) return c.redirect('/login', 303);
  const f = await c.req.parseBody();
  const next = inStore(safeReturn(String(f.next || ''), '/'), store);
  if (c.var.user) return c.redirect(next, 303);
  const a = await otherAccount(c);
  if (!a) return c.redirect(`/${store}/x/login?err=` + encodeURIComponent('Please sign in again.'), 303);
  await signIn(c, a.uid);
  return c.redirect(next, 303);
});

/* ====================================================================== passkeys
   A passkey belongs to one address (WebAuthn rule), so the main site and the vendor-app address each
   have their own. Registration needs a signed-in account; sign-in uses discoverable credentials. */
const rpOf = (c: C) => ({ rpID: new URL(c.req.url).hostname, origin: new URL(c.req.url).origin });

app.post('/auth/passkey/register/options', requireUser, csrfCheck, async (c) => {
  const u = c.var.user!;
  const { rpID } = rpOf(c);
  const have = (await c.env.DB.prepare('SELECT credential_id, transports FROM user_passkeys WHERE user_id = ? AND rp_id = ?').bind(u.id, rpID)
    .all<{ credential_id: string; transports: string | null }>()).results;
  const options = await generateRegistrationOptions({
    rpName: 'B Luxury', rpID, userName: u.username, userDisplayName: u.full_name || u.username,
    userID: new Uint8Array(new TextEncoder().encode('bl-' + u.id)), attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
    excludeCredentials: have.map((h) => ({ id: h.credential_id, transports: h.transports ? JSON.parse(h.transports) : undefined })),
  });
  await c.env.KV.put('pk_reg:' + u.id, options.challenge, { expirationTtl: 300 });
  return c.json(options, 200, { 'Cache-Control': 'no-store' });
});

app.post('/auth/passkey/register/verify', requireUser, csrfCheck, async (c) => {
  const u = c.var.user!;
  const { rpID, origin } = rpOf(c);
  const challenge = await c.env.KV.get('pk_reg:' + u.id);
  if (!challenge) return c.json({ error: 'This took too long. Please try again.' }, 400);
  await c.env.KV.delete('pk_reg:' + u.id);
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Bad request' }, 400); }
  let v;
  try { v = await verifyRegistrationResponse({ response: body?.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID }); }
  catch { return c.json({ error: 'Your device did not confirm. Please try again.' }, 400); }
  if (!v.verified || !v.registrationInfo) return c.json({ error: 'Your device did not confirm. Please try again.' }, 400);
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  const name = String(body?.name || '').trim().slice(0, 60) || (credentialDeviceType === 'multiDevice' ? 'Synced passkey' : 'This device');
  await c.env.DB.prepare(`INSERT OR REPLACE INTO user_passkeys (credential_id, user_id, public_key, counter, transports, device_type, backed_up, rp_id, name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(credential.id, u.id, isoBase64URL.fromBuffer(credential.publicKey), credential.counter, JSON.stringify(credential.transports ?? []),
      credentialDeviceType, credentialBackedUp ? 1 : 0, rpID, name).run();
  deleteCookie(c, 'bl_pk_offer', { path: '/' });
  return c.json({ ok: true });
});

app.post('/auth/passkey/login/options', async (c) => {
  if (await limited(c.env, 'rl:pk:' + ip(c), 30, 600)) return c.json({ error: 'Too many attempts. Please wait a few minutes.' }, 429);
  const { rpID } = rpOf(c);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
  const challengeId = randomToken(18);
  await c.env.KV.put('pk_auth:' + challengeId, options.challenge, { expirationTtl: 300 });
  return c.json({ challengeId, options }, 200, { 'Cache-Control': 'no-store' });
});

app.post('/auth/passkey/login/verify', async (c) => {
  const env = c.env;
  const { rpID, origin } = rpOf(c);
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Bad request' }, 400); }
  const cid = String(body?.challengeId || '');
  const challenge = /^[\w-]{10,64}$/.test(cid) ? await env.KV.get('pk_auth:' + cid) : null;
  if (!challenge) return c.json({ error: 'This took too long. Please try again.' }, 400);
  await env.KV.delete('pk_auth:' + cid);
  const credId = String(body?.response?.id || '');
  const pk = await env.DB.prepare(`SELECT p.*, COALESCE(u.status,'active') AS status FROM user_passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ? AND p.rp_id = ?`)
    .bind(credId, rpID).first<{ credential_id: string; user_id: number; public_key: string; counter: number; transports: string | null; status: string }>();
  if (!pk) return c.json({ error: 'This passkey is not registered here. Sign in another way, then turn on fingerprint / Face ID again.' }, 400);
  if (pk.status !== 'active') return c.json({ error: 'This account cannot sign in.' }, 403);
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response: body.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID,
      credential: { id: pk.credential_id, publicKey: new Uint8Array(isoBase64URL.toBuffer(pk.public_key)), counter: pk.counter, transports: pk.transports ? JSON.parse(pk.transports) : undefined },
    });
  } catch { return c.json({ error: 'Your device did not confirm. Please try again.' }, 400); }
  if (!v.verified) return c.json({ error: 'Your device did not confirm. Please try again.' }, 400);
  await env.DB.prepare(`UPDATE user_passkeys SET counter = ?, last_used_at = datetime('now') WHERE credential_id = ?`).bind(v.authenticationInfo.newCounter, pk.credential_id).run();
  await signIn(c, pk.user_id, false);
  return c.json({ ok: true, redirect: safeReturn(body?.next, '/') });
});

/* Sign up with fingerprint / Face ID: a brand-new buyer account whose only way in is this passkey.
   The account is created only after the device has proved the passkey (verify step). */
app.post('/auth/passkey/signup/options', async (c) => {
  if (await limited(c.env, 'rl:pksu:' + ip(c), 8, 3600)) return c.json({ error: 'Too many new accounts from this network. Please try again later.' }, 429);
  const { rpID } = rpOf(c);
  const username = uname('shopper');
  const handle = crypto.getRandomValues(new Uint8Array(16));
  const options = await generateRegistrationOptions({
    rpName: 'B Luxury', rpID, userName: 'B Luxury · ' + username, userDisplayName: 'B Luxury shopper',
    userID: handle, attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const challengeId = randomToken(18);
  await c.env.KV.put('pk_new:' + challengeId, JSON.stringify({ challenge: options.challenge, username }), { expirationTtl: 300 });
  return c.json({ challengeId, options }, 200, { 'Cache-Control': 'no-store' });
});

app.post('/auth/passkey/signup/verify', async (c) => {
  const env = c.env;
  const { rpID, origin } = rpOf(c);
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Bad request' }, 400); }
  const cid = String(body?.challengeId || '');
  const raw = /^[\w-]{10,64}$/.test(cid) ? await env.KV.get('pk_new:' + cid) : null;
  if (!raw) return c.json({ error: 'This took too long. Please try again.' }, 400);
  await env.KV.delete('pk_new:' + cid);
  const st = JSON.parse(raw) as { challenge: string; username: string };
  let v;
  try { v = await verifyRegistrationResponse({ response: body?.response, expectedChallenge: st.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true }); }
  catch { return c.json({ error: 'Your device did not confirm. Please try again.' }, 400); }
  if (!v.verified || !v.registrationInfo) return c.json({ error: 'Your device did not confirm. Please try again.' }, 400);
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  if (await env.DB.prepare('SELECT 1 FROM user_passkeys WHERE credential_id = ?').bind(credential.id).first()) return c.json({ error: 'This passkey is already in use. Please sign in instead.' }, 409);
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const email = `passkey-${randomToken(9).toLowerCase().replace(/[^a-z0-9]/g, '')}@users.invalid`;
  const u = await env.DB.prepare(`INSERT INTO users (email, username, password_hash, salt, role, signup_ip) VALUES (?, ?, ?, ?, 'buyer', ?) RETURNING id`)
    .bind(email, st.username, NO_PASSWORD, salt, ip(c)).first<{ id: number }>();
  if (!u) return c.json({ error: 'Could not create your account. Please try again.' }, 500);
  const KINDS: Record<string, string> = { face: 'Face ID', fingerprint: 'Fingerprint', touchid: 'Touch ID', hello: 'Windows Hello' };
  const kind = KINDS[String(body?.kind)] ?? 'Fingerprint / Face ID';
  await env.DB.prepare(`INSERT INTO user_passkeys (credential_id, user_id, public_key, counter, transports, device_type, backed_up, rp_id, name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(credential.id, u.id, isoBase64URL.fromBuffer(credential.publicKey), credential.counter, JSON.stringify(credential.transports ?? []),
      credentialDeviceType, credentialBackedUp ? 1 : 0, rpID, kind).run();
  try { await env.EVENTS.send({ type: 'user.signup', userId: u.id }); } catch { /* queue optional locally */ }
  await signIn(c, u.id, false);
  return c.json({ ok: true, redirect: addMsg(safeReturn(body?.next, '/'), `Welcome! Your account is ready. Next time just tap ${kind}. Tip: in My account, add WhatsApp, Google or a password so you can still get in if you change your phone.`) });
});

app.post('/auth/passkey/:id/delete', requireUser, csrfCheck, async (c) => {
  await c.env.DB.prepare('DELETE FROM user_passkeys WHERE credential_id = ? AND user_id = ?').bind(c.req.param('id'), c.var.user!.id).run();
  return c.redirect('/account?msg=' + encodeURIComponent('Passkey removed.'), 303);
});

export default app;
