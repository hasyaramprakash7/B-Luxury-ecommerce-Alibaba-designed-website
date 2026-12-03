// Accounts and sign-in methods. One account (users.id) can have several verified ways in:
// WhatsApp (phone proven by an inbound message), Google / LinkedIn (provider "sub"), and passkeys.
// A session is only ever created after one of them is verified, so on any phone a person opens,
// only their own account opens. Unverified phone numbers or emails never open an account.
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, Env } from '../types';
import { createSession } from './session';
import { randomToken } from './auth';
import { revokeUserSessions } from './approval';

type C = Context<AppEnv>;
export type Provider = 'google' | 'whatsapp' | 'linkedin';

/** Value stored in password_hash for accounts without a password: it can never match. */
export const NO_PASSWORD = '!';
const unusableSalt = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

/** E.164 phone ("+919876543210") from what a person typed; Indian 10-digit numbers get +91. Null if not a phone. */
export function normalizePhone(raw: string, country = ''): string | null {
  const s = (raw || '').trim();
  let d = s.replace(/[^\d]/g, '');
  if (!d) return null;
  if (s.startsWith('+')) return d.length >= 8 && d.length <= 15 ? '+' + d : null;
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10 && (!country || /india/i.test(country))) d = '91' + d;
  return d.length >= 11 && d.length <= 15 ? '+' + d : null;
}

/* ------------------------------------------------------------- addresses */
/** The vendor-app host for a main host and back (works for any *.workers.dev account or custom host). */
export const isAppsHost = (host: string) => host.startsWith('bluxury-apps.');
export function mainOrigin(url: string): string {
  const u = new URL(url);
  return isAppsHost(u.host) ? u.origin.replace('//bluxury-apps.', '//bluxury-ecommerce-website.') : u.origin;
}
/** Only relative same-site paths (never "//evil" or "/\\evil"), and never back to a sign-in page. */
export function safeReturn(p: unknown, fallback = '/'): string {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || p.length > 300) return fallback;
  if (/^\/(login|signup|logout|auth)(\/|\?|$)/.test(p) || /^\/[a-z0-9-]+\/x\/(login|signup)(\/|\?|$)/.test(p)) return fallback;
  return p;
}

/* ------------------------------------------------------------- accounts */
export function uname(base: string): string {
  const b = base.toLowerCase().replace(/[^a-z0-9._-]+/g, '').slice(0, 18) || 'user';
  return `${b}_${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)}`;
}

interface Found { userId: number; created: boolean; linked: boolean; note?: string }

/**
 * Find the account for a verified identity, or create one.
 * Google/LinkedIn: a verified email that already belongs to an account links to it (buyers and vendors only;
 * admins keep password sign-in). Because older accounts never proved their email, linking also turns the old
 * password off and signs out other devices, so nobody who registered that email first keeps a way in.
 */
export async function findOrCreate(env: Env, provider: Provider, providerId: string,
  info: { email?: string | null; emailVerified?: boolean; name?: string | null; phone?: string | null }): Promise<Found | { error: string }> {
  const db = env.DB;
  const hit = await db.prepare(`SELECT i.user_id, COALESCE(u.status,'active') AS status FROM auth_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.provider_id = ?`)
    .bind(provider, providerId).first<{ user_id: number; status: string }>();
  if (hit) {
    if (hit.status !== 'active') return { error: hit.status === 'suspended' ? 'This account has been suspended. Please contact B Luxury support.' : 'This account cannot sign in yet.' };
    await db.prepare(`UPDATE auth_identities SET last_used_at = datetime('now') WHERE provider = ? AND provider_id = ?`).bind(provider, providerId).run();
    return { userId: hit.user_id, created: false, linked: false };
  }

  // WhatsApp: the phone may already be verified on an account (e.g. added from Account settings later)
  if (provider === 'whatsapp' && info.phone) {
    const u = await db.prepare(`SELECT id, COALESCE(status,'active') AS status FROM users WHERE verified_phone = ?`).bind(info.phone).first<{ id: number; status: string }>();
    if (u) {
      if (u.status !== 'active') return { error: 'This account cannot sign in.' };
      await db.prepare(`INSERT OR IGNORE INTO auth_identities (user_id, provider, provider_id) VALUES (?, 'whatsapp', ?)`).bind(u.id, providerId).run();
      return { userId: u.id, created: false, linked: true };
    }
  }

  const email = (info.email || '').trim().toLowerCase();
  if (email && info.emailVerified) {
    const u = await db.prepare(`SELECT id, role, COALESCE(status,'active') AS status FROM users WHERE lower(email) = ?`).bind(email).first<{ id: number; role: string; status: string }>();
    if (u) {
      if (u.role === 'admin') return { error: 'Admin accounts sign in with their password.' };
      if (u.status !== 'active' && u.status !== 'guest') return { error: u.status === 'suspended' ? 'This account has been suspended. Please contact B Luxury support.' : 'This account is awaiting approval.' };
      await db.batch([
        db.prepare(`INSERT INTO auth_identities (user_id, provider, provider_id, email) VALUES (?, ?, ?, ?)`).bind(u.id, provider, providerId, email),
        db.prepare(`UPDATE users SET password_hash = ?, salt = ? WHERE id = ? AND password_hash <> ?`).bind(NO_PASSWORD, unusableSalt(), u.id, NO_PASSWORD),
      ]);
      await revokeUserSessions(env.KV, u.id);
      return { userId: u.id, created: false, linked: true, note: 'Your account is now linked. For safety the old password was turned off; you can set a new one in Account.' };
    }
  }

  // new account
  const name = (info.name || '').trim().slice(0, 80) || null;
  const placeholder = email && info.emailVerified ? email : `${provider}-${randomToken(9).toLowerCase().replace(/[^a-z0-9]/g, '')}@users.invalid`;
  const base = provider === 'whatsapp' ? 'wa' + (info.phone || '').slice(-4) : (email.split('@')[0] || name || provider);
  for (let i = 0; i < 4; i++) {
    try {
      const r = await db.prepare(`INSERT INTO users (email, username, password_hash, salt, role, full_name, verified_phone, phone) VALUES (?, ?, ?, ?, 'buyer', ?, ?, ?) RETURNING id`)
        .bind(placeholder, uname(base), NO_PASSWORD, unusableSalt(), name, info.phone || null, info.phone || null).first<{ id: number }>();
      if (!r) continue;
      await db.prepare(`INSERT INTO auth_identities (user_id, provider, provider_id, email) VALUES (?, ?, ?, ?)`).bind(r.id, provider, providerId, email || null).run();
      return { userId: r.id, created: true, linked: false };
    } catch { /* username clash: try another */ }
  }
  return { error: 'Could not create your account. Please try again.' };
}

const LABEL: Record<Provider, string> = { whatsapp: 'WhatsApp number', google: 'Google account', linkedin: 'LinkedIn account' };

/**
 * Adds a verified way in to an account the person is already signed in to (a backup for passkey-only accounts).
 * Refuses when that WhatsApp number / Google / LinkedIn account already opens a different B Luxury account.
 */
export async function linkIdentity(env: Env, userId: number, provider: Provider, providerId: string,
  info: { email?: string | null; emailVerified?: boolean; phone?: string | null }): Promise<{ note: string } | { error: string }> {
  const db = env.DB;
  const taken = `This ${LABEL[provider]} already belongs to another B Luxury account. Sign out and sign in with it instead.`;
  const hit = await db.prepare('SELECT user_id FROM auth_identities WHERE provider = ? AND provider_id = ?').bind(provider, providerId).first<{ user_id: number }>();
  if (hit && hit.user_id !== userId) return { error: taken };
  if (provider === 'whatsapp' && info.phone) {
    const other = await db.prepare('SELECT id FROM users WHERE verified_phone = ? AND id <> ?').bind(info.phone, userId).first();
    if (other) return { error: taken };
  }
  const email = (info.email || '').trim().toLowerCase() || null;
  if (!hit) await db.prepare('INSERT INTO auth_identities (user_id, provider, provider_id, email) VALUES (?, ?, ?, ?)').bind(userId, provider, providerId, email).run();
  if (provider === 'whatsapp' && info.phone) {
    await db.prepare('UPDATE users SET verified_phone = ?, phone = COALESCE(phone, ?) WHERE id = ?').bind(info.phone, info.phone, userId).run();
    await linkGuestOrders(env, userId, info.phone);
  }
  // an account made with only a passkey has a placeholder email: use the verified one if nobody else has it
  if (email && info.emailVerified) {
    try {
      await db.prepare(`UPDATE users SET email = ? WHERE id = ? AND email LIKE '%@users.invalid' AND NOT EXISTS (SELECT 1 FROM users WHERE lower(email) = ?)`)
        .bind(email, userId, email).run();
    } catch { /* email in use */ }
  }
  return { note: `Your ${LABEL[provider]} is now linked. You can use it to sign in, even on a new phone.` };
}

/** Moves guest orders placed with this (now verified) phone into the account. Returns how many moved. */
export async function linkGuestOrders(env: Env, userId: number, phone: string): Promise<number> {
  const r = await env.DB.prepare(`UPDATE orders SET buyer_id = ?, guest_token = NULL
      WHERE guest_phone = ? AND buyer_id IN (SELECT id FROM users WHERE status = 'guest')`).bind(userId, phone).run();
  return r.meta.changes ?? 0;
}

/** Creates the session (the cart in this browser merges into the account on the next cart request). */
export async function signIn(c: C, userId: number, offerPasskey = false): Promise<void> {
  await createSession(c, userId);
  try { await c.env.DB.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).bind(userId).run(); } catch { /* ignore */ }
  if (offerPasskey) {
    const has = await c.env.DB.prepare('SELECT 1 FROM user_passkeys WHERE user_id = ? LIMIT 1').bind(userId).first();
    // readable by auth.js, which offers "Turn on fingerprint / Face ID" once
    if (!has) setCookie(c, 'bl_pk_offer', '1', { path: '/', sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: 600 });
  }
}

/* ------------------------------------------------- browser binding + handoff */
/** A random value kept in this browser so a sign-in started here can only finish here. */
export function bindBrowser(c: C, name: string): string {
  const v = randomToken(24);
  setCookie(c, name, v, { path: '/', httpOnly: true, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: 900 });
  return v;
}
export function boundBrowser(c: C, name: string, expected: string): boolean {
  const v = getCookie(c, name);
  deleteCookie(c, name, { path: '/' });
  return !!v && !!expected && v === expected;
}

/** After an OAuth sign-in on the main address for a vendor app: a 60-second, single-use token. */
export async function createHandoff(env: Env, data: { userId: number; returnTo: string; nonce: string; offer?: boolean; note?: string }): Promise<string> {
  const t = randomToken(32);
  await env.KV.put('handoff:' + t, JSON.stringify(data), { expirationTtl: 60 });
  return t;
}
export async function consumeHandoff(env: Env, t: string): Promise<{ userId: number; returnTo: string; nonce: string; offer?: boolean; note?: string } | null> {
  if (!/^[\w-]{20,64}$/.test(t)) return null;
  const raw = await env.KV.get('handoff:' + t);
  if (!raw) return null;
  await env.KV.delete('handoff:' + t);
  try { return JSON.parse(raw); } catch { return null; }
}
