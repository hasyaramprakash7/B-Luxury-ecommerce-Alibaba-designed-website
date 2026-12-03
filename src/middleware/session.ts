// A1/B3. Loads user from the KV session cookie (`bl_session`, or `bl_s_<slug>` inside a vendor app), sets c.var.user / c.var.csrf.
// Accounts that are pending / rejected / suspended are treated as signed out; sessions older than a revoke stamp are ignored.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv, SessionUser } from '../types';
import { loadSession, refreshSession } from '../lib/session';

const SKIP = /^\/(css|js|img|media|fonts|icons|favicon\.ico|robots\.txt)(\/|$|\.)/;

interface Row {
  id: number; email: string; username: string; role: SessionUser['role']; full_name: string | null;
  status: string | null; is_super: number | null;
  vid: number | null; vslug: string | null; vname: string | null;
}

export const sessionMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', null);
  c.set('csrf', '');
  if (!SKIP.test(c.req.path) && /(^|;\s*)bl_s/.test(c.req.header('cookie') || '')) {
    const s = await loadSession(c);
    if (s) {
      const row = await c.env.DB.prepare(
        `SELECT u.id, u.email, u.username, u.role, u.full_name, u.status, u.is_super,
                v.id AS vid, v.slug AS vslug, v.company_name AS vname
           FROM users u LEFT JOIN vendors v ON v.user_id = u.id WHERE u.id = ?`,
      ).bind(s.uid).first<Row>();
      if (row && (row.status ?? 'active') === 'active') {
        const rev = parseInt((await c.env.KV.get('revoke:' + row.id)) || '0', 10);
        if (!rev || s.created > rev) {
          c.set('user', {
            id: row.id, email: row.email, username: row.username, role: row.role, full_name: row.full_name,
            is_super: row.is_super === 1, status: row.status ?? 'active',
            vendor: row.vid ? { id: row.vid, slug: row.vslug!, company_name: row.vname! } : null,
          });
          c.set('csrf', s.csrf);
          await refreshSession(c, s);
        }
      }
    }
  }
  await next();
};
