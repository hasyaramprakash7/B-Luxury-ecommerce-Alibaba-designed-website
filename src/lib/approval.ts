import type { Env } from '../types';
import { pushLive } from '../do/notify';
// B3: approval workflow helpers shared by auth, admin console and seller (resubmit).
type DB = D1Database;

/** Insert a notification row for one user (best effort). */
export async function notify(db: DB, userId: number, kind: string, body: string, link?: string | null, env?: Env): Promise<void> {
  if (env) await pushLive(env, userId, { kind, body, link });
  try {
    await db.prepare('INSERT INTO notifications (user_id, kind, body, link) VALUES (?,?,?,?)').bind(userId, kind, body, link ?? null).run();
  } catch { /* never block the main action */ }
}

/** Notify every main admin (is_super=1, active). */
export async function notifySupers(db: DB, kind: string, body: string, link?: string | null, env?: Env): Promise<void> {
  if (env) {
    try {
      const ids = (await db.prepare("SELECT id FROM users WHERE is_super = 1 AND status = 'active'").all<{ id: number }>()).results;
      await Promise.all(ids.map((u) => pushLive(env, u.id, { kind, body, link })));
    } catch { /* best effort */ }
  }
  try {
    await db.prepare(
      `INSERT INTO notifications (user_id, kind, body, link)
       SELECT id, ?1, ?2, ?3 FROM users WHERE is_super = 1 AND status = 'active'`,
    ).bind(kind, body, link ?? null).run();
  } catch { /* ignore */ }
}

/**
 * Seller edited a rejected (or pending) business and asks for another review.
 * Sets approval_status back to 'pending', clears the note and tells the main admins.
 * Returns false when the vendor does not exist or is already approved.
 */
export async function resubmitVendor(db: DB, vendorId: number): Promise<boolean> {
  const v = await db.prepare('SELECT id, company_name, approval_status FROM vendors WHERE id = ?').bind(vendorId).first<{ id: number; company_name: string; approval_status: string }>();
  if (!v || v.approval_status === 'approved') return false;
  await db.prepare("UPDATE vendors SET approval_status = 'pending', approval_note = NULL, approved_at = NULL, approved_by = NULL WHERE id = ?").bind(vendorId).run();
  await notifySupers(db, 'business.resubmitted', `${v.company_name} resubmitted its business for review.`, `/admin/main/businesses/${vendorId}`);
  return true;
}

/** Strong, readable one-time password (no ambiguous characters), default 16 chars: letters + digit + symbol. */
export function generatePassword(len = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const sym = '!@#$%*-_+=?';
  const out: string[] = [];
  const rnd = crypto.getRandomValues(new Uint32Array(len));
  for (let i = 0; i < len - 2; i++) out.push(alphabet[rnd[i] % alphabet.length]);
  out.push(String(rnd[len - 2] % 10));
  out.push(sym[rnd[len - 1] % sym.length]);
  const sh = crypto.getRandomValues(new Uint32Array(out.length));
  for (let i = out.length - 1; i > 0; i--) { const j = sh[i] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

/** Invalidate every existing session of a user: sessions created before this timestamp are ignored. */
export async function revokeUserSessions(kv: KVNamespace, userId: number): Promise<void> {
  await kv.put('revoke:' + userId, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 91 }); // outlives the 90-day sessions
}
