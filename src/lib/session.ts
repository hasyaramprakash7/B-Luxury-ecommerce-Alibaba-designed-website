// A1 owns. KV-backed sessions + CSRF helpers.
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv } from '../types';
import { randomToken, timingSafeEqual } from './auth';

export const SESSION_COOKIE = 'bl_session';
export const SESSION_TTL = 60 * 60 * 24 * 90; // 90 days, renewed while the account is used (see refreshSession)
const REFRESH_AFTER = 24 * 3600 * 1000;       // renew at most once a day

export interface SessionData { uid: number; csrf: string; created: number; seen?: number }

const isHttps = (c: Context<AppEnv>) => new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';

/** COOKIE_DOMAIN (e.g. ".bluxury.in") is used only when this request's host is inside it. */
function cookieDomain(c: Context<AppEnv>): string | undefined {
  const d = (c.env.COOKIE_DOMAIN || '').trim().toLowerCase();
  if (!d) return undefined;
  const host = new URL(c.req.url).hostname.toLowerCase(), bare = d.replace(/^\./, '');
  return host === bare || host.endsWith('.' + bare) ? d : undefined;
}
/* ---------------------------------------------------------- one sign-in per vendor app
   All vendor apps live on one address (bluxury-apps.*), one folder per store. Each store's app keeps its own
   sign-in cookie (bl_s_<slug>), so signing out of one store's app leaves the person signed in to the others.
   The store comes from: an explicit choice (OAuth callback), the x-bl-store header (set by the /<slug>/x/
   proxy), the path (/<slug>/...), or the same-address page that made the request (Referer). */
const STORE_PICK = new WeakMap<Request, string>();
let slugCache: { at: number; set: Set<string> } | null = null;
async function storeSlugs(env: AppEnv['Bindings']): Promise<Set<string>> {
  if (slugCache && Date.now() - slugCache.at < 60_000) return slugCache.set;
  try {
    const { results } = await env.DB.prepare('SELECT slug FROM vendors WHERE slug IS NOT NULL').all<{ slug: string }>();
    slugCache = { at: Date.now(), set: new Set(results.map((r) => r.slug)) };
  } catch { slugCache = { at: Date.now(), set: slugCache?.set ?? new Set() }; }
  return slugCache.set;
}
const firstSeg = (p: string) => p.split('/')[1] || '';
const onAppsHost = (c: Context<AppEnv>) => new URL(c.req.url).hostname.startsWith('bluxury-apps.');

/** The store whose app this request belongs to ('' on the main address or outside any store). */
export async function appStore(c: Context<AppEnv>): Promise<string> {
  if (!onAppsHost(c)) return '';
  const picked = STORE_PICK.get(c.req.raw);
  if (picked !== undefined) return picked;
  const here = new URL(c.req.url);
  const cands = [c.req.header('x-bl-store') || '', firstSeg(here.pathname)];
  try { const r = new URL(c.req.header('referer') || ''); if (r.host === here.host) cands.push(firstSeg(r.pathname)); } catch { /* none */ }
  const ok = cands.filter((s) => /^[a-z0-9][a-z0-9-]{0,60}$/.test(s));
  if (!ok.length) return '';
  const slugs = await storeSlugs(c.env);
  return ok.find((s) => slugs.has(s)) || '';
}
/** Use this store's sign-in for the rest of the request (e.g. coming back from Google). */
export function pickStore(c: Context<AppEnv>, slug: string) { if (onAppsHost(c)) STORE_PICK.set(c.req.raw, slug); }
const STORE_COOKIE = 'bl_s_';
export async function sessionCookieName(c: Context<AppEnv>): Promise<string> {
  const s = await appStore(c);
  return s ? STORE_COOKIE + s : SESSION_COOKIE;
}

function setSessionCookie(c: Context<AppEnv>, name: string, token: string) {
  setCookie(c, name, token, {
    path: '/', httpOnly: true, secure: isHttps(c), sameSite: 'Lax', maxAge: SESSION_TTL, domain: name === SESSION_COOKIE ? cookieDomain(c) : undefined,
  });
}

/** Creates a session for `userId`, sets the cookie, returns the csrf token. */
export async function createSession(c: Context<AppEnv>, userId: number): Promise<string> {
  const token = randomToken(32);
  const data: SessionData = { uid: userId, csrf: randomToken(24), created: Date.now(), seen: Date.now() };
  await c.env.KV.put('sess:' + token, JSON.stringify(data), { expirationTtl: SESSION_TTL });
  setSessionCookie(c, await sessionCookieName(c), token);
  c.set('csrf', data.csrf);
  return data.csrf;
}

/** Rolling sessions: an active visit pushes the 90-day expiry forward (at most once a day). */
export async function refreshSession(c: Context<AppEnv>, s: SessionData): Promise<void> {
  if (Date.now() - (s.seen ?? s.created) < REFRESH_AFTER) return;
  const name = await sessionCookieName(c);
  const token = getCookie(c, name);
  if (!token) return;
  const next: SessionData = { ...s, seen: Date.now() };
  const put = c.env.KV.put('sess:' + token, JSON.stringify(next), { expirationTtl: SESSION_TTL });
  try { c.executionCtx.waitUntil(put); } catch { await put; }
  setSessionCookie(c, name, token);
}

async function readSession(c: Context<AppEnv>, token: string | undefined): Promise<SessionData | null> {
  if (!token || token.length > 128) return null;
  const raw = await c.env.KV.get('sess:' + token);
  if (!raw) return null;
  try { return JSON.parse(raw) as SessionData; } catch { return null; }
}
export async function loadSession(c: Context<AppEnv>): Promise<SessionData | null> {
  return readSession(c, getCookie(c, await sessionCookieName(c)));
}

/**
 * On a store's sign-in page: the account this phone is signed in to in another store's app (for a one-tap
 * "Continue as ..."). Only sessions this browser already holds; null on the main address.
 */
export async function otherAppSession(c: Context<AppEnv>): Promise<SessionData | null> {
  if (!(await appStore(c))) return null;
  const mine = await sessionCookieName(c);
  const all = getCookie(c);
  const names = Object.keys(all).filter((n) => n !== mine && (n.startsWith(STORE_COOKIE) || n === SESSION_COOKIE)).slice(0, 8);
  for (const n of names) {
    const s = await readSession(c, all[n]);
    if (s) return s;
  }
  return null;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const name = await sessionCookieName(c);
  const token = getCookie(c, name);
  if (token) await c.env.KV.delete('sess:' + token);
  deleteCookie(c, name, { path: '/', secure: isHttps(c) });
  const domain = cookieDomain(c);
  if (domain && name === SESSION_COOKIE) deleteCookie(c, name, { path: '/', secure: isHttps(c), domain });
}

const wantsJson = (c: Context<AppEnv>) =>
  c.req.path.startsWith('/api/') || (c.req.header('accept') || '').includes('application/json');

/** Redirects to /login?next=... (or 401 JSON for API calls) when not signed in. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) {
    if (wantsJson(c)) return c.json({ error: 'Authentication required' }, 401);
    const u = new URL(c.req.url);
    return c.redirect('/login?next=' + encodeURIComponent(u.pathname + u.search), 302);
  }
  await next();
};

/** Requires `role` (admins also pass unless adminToo=false). Vendors must have a vendor record. */
export function requireRole(role: 'buyer' | 'vendor' | 'admin', opts: { adminToo?: boolean } = {}): MiddlewareHandler<AppEnv> {
  const adminToo = opts.adminToo ?? true;
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      if (wantsJson(c)) return c.json({ error: 'Authentication required' }, 401);
      return c.redirect('/login?next=' + encodeURIComponent(new URL(c.req.url).pathname + new URL(c.req.url).search), 302);
    }
    const ok = user.role === role || (adminToo && user.role === 'admin');
    if (!ok || (role === 'vendor' && user.role === 'vendor' && !user.vendor)) {
      if (wantsJson(c)) return c.json({ error: 'Forbidden' }, 403);
      return c.html('<h1>403 — Forbidden</h1><p><a href="/">Back to B Luxury</a></p>', 403);
    }
    await next();
  };
}

/**
 * Validates the CSRF token: header `x-csrf-token` or form field `_csrf` (urlencoded / multipart).
 * The parsed body is cached by Hono, so handlers can still call c.req.parseBody().
 */
export async function verifyCsrf(c: Context<AppEnv>): Promise<boolean> {
  const expected = c.get('csrf');
  if (!expected) return false;
  const hdr = c.req.header('x-csrf-token');
  if (hdr) return timingSafeEqual(hdr, expected);
  const ct = c.req.header('content-type') || '';
  if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
    try {
      const body = await c.req.parseBody();
      const v = body['_csrf'];
      return typeof v === 'string' && timingSafeEqual(v, expected);
    } catch { return false; }
  }
  return false;
}

/** Middleware: rejects unsafe-method requests without a valid csrf token (403). */
export const csrfCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  if (!(await verifyCsrf(c))) {
    return wantsJson(c)
      ? c.json({ error: 'Invalid CSRF token' }, 403)
      : c.html('<h1>403 — Invalid or missing CSRF token</h1><p>Please go back, reload the page and try again.</p>', 403);
  }
  await next();
};

/** Main (super) admin only: anonymous -> /login, other users -> 403. */
export const requireSuper: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  if (!user) {
    if (wantsJson(c)) return c.json({ error: 'Authentication required' }, 401);
    return c.redirect('/login?next=' + encodeURIComponent(new URL(c.req.url).pathname + new URL(c.req.url).search), 302);
  }
  if (user.role !== 'admin' || !user.is_super) {
    if (wantsJson(c)) return c.json({ error: 'Forbidden' }, 403);
    return c.html('<h1>403 — Main admin only</h1><p><a href="/admin">Back to admin</a></p>', 403);
  }
  c.header('Cache-Control', 'no-store');
  await next();
};
