// A1 owns. Loads user from KV session cookie `bl_session`, sets c.var.user / c.var.csrf.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv, SessionUser } from '../types';
import { loadSession } from '../lib/session';

const SKIP = /^\/(css|js|img|media|fonts|favicon\.ico|robots\.txt)(\/|$|\.)/;

interface Row {
  id: number; email: string; username: string; role: SessionUser['role']; full_name: string | null;
  vid: number | null; vslug: string | null; vname: string | null;
}

export const sessionMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('user', null);
  c.set('csrf', '');
  if (!SKIP.test(c.req.path) && c.req.header('cookie')?.includes('bl_session=')) {
    const s = await loadSession(c);
    if (s) {
      const row = await c.env.DB.prepare(
        `SELECT u.id, u.email, u.username, u.role, u.full_name,
                v.id AS vid, v.slug AS vslug, v.company_name AS vname
           FROM users u LEFT JOIN vendors v ON v.user_id = u.id WHERE u.id = ?`,
      ).bind(s.uid).first<Row>();
      if (row) {
        c.set('user', {
          id: row.id, email: row.email, username: row.username, role: row.role, full_name: row.full_name,
          vendor: row.vid ? { id: row.vid, slug: row.vslug!, company_name: row.vname! } : null,
        });
        c.set('csrf', s.csrf);
      }
    }
  }
  await next();
};
