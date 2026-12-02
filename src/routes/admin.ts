// A5 owns. Admin console: KPIs, vendor/product moderation, orders, category CRUD, audit trail (D1 table audit_log).
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { html } from '../lib/html';
import { verifyCsrf } from '../lib/session';
import mainAdmin from './admin-main';
import { slugify } from '../lib/reserved';
import {
  adminPage, dashboardView, vendorsView, productsView, ordersView, categoriesView, auditTable, pager,
  type AuditRow, type VendorRow, type ProductRow, type OrderRow, type CatRow,
} from '../views/admin';

const app = new Hono<AppEnv>();
const PAGE = 50;
type C = Context<AppEnv>;

const guard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = c.get('user');
  if (!u) return c.redirect('/login?next=' + encodeURIComponent(new URL(c.req.url).pathname + new URL(c.req.url).search));
  if (u.role !== 'admin') return c.html('<h1>403 - Admins only</h1><p><a href="/">Back home</a></p>', 403);
  c.header('Cache-Control', 'no-store');
  await next();
};
app.use('/admin', guard);
app.use('/admin/*', guard);
app.route('/', mainAdmin);

/** Verify badge + vendor suspension stay with the main admin only. */
const superOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')?.is_super) return c.html('<h1>403 - Main admin only</h1><p><a href="/admin">Back</a></p>', 403);
  await next();
};
app.use('/admin/vendors/:id/verify', superOnly);
app.use('/admin/vendors/:id/suspend', superOnly);

/** CSRF: every POST must carry the session token (field `_csrf`). Returns parsed body or null. */
async function post(c: C): Promise<Record<string, string> | null> {
  if (!(await verifyCsrf(c))) return null;
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (typeof v === 'string') out[k] = v;
  return out;
}
const bad = (c: C) => c.html('<h1>403 - Invalid or missing CSRF token</h1><p><a href="/admin">Back</a></p>', 403);

async function audit(c: C, action: string, type: string, id: string | number, detail?: string) {
  const u = c.get('user')!;
  try {
    await c.env.DB.prepare('INSERT INTO audit_log (actor_id, action, target_type, target_id, detail) VALUES (?,?,?,?,?)')
      .bind(u.id, action, type, String(id), detail ?? null).run();
  } catch {
    // fall back to KV when migration 0002 is not applied yet
    try { await c.env.KV.put(`audit:${Date.now()}:${u.id}`, JSON.stringify({ action, type, id, detail }), { expirationTtl: 60 * 60 * 24 * 90 }); } catch { /* ignore */ }
  }
}
const back = (c: C, to: string, msg: string) => c.redirect(`${to}${to.includes('?') ? '&' : '?'}ok=${encodeURIComponent(msg)}`);
const num = (v: string | undefined) => { const n = parseInt(v ?? '', 10); return Number.isFinite(n) ? n : null; };
const pageOf = (c: C) => Math.max(1, num(c.req.query('page')) ?? 1);
const flash = (c: C) => c.req.query('ok') ?? undefined;
const like = (q: string) => `%${q.replace(/[%_]/g, '')}%`;

app.get('/admin', async (c) => {
  const db = c.env.DB;
  const one = async (sql: string) => (await db.prepare(sql).first<{ n: number }>())?.n ?? 0;
  const s = {
    users: await one('SELECT COUNT(*) n FROM users'),
    vendors: await one('SELECT COUNT(*) n FROM vendors'),
    unverified: await one("SELECT COUNT(*) n FROM vendors WHERE verified=0 AND status='active'"),
    suspended: await one("SELECT COUNT(*) n FROM vendors WHERE status='suspended'"),
    products: await one("SELECT COUNT(*) n FROM products WHERE status='active'"),
    orders: await one('SELECT COUNT(*) n FROM orders'),
    orders7: await one("SELECT COUNT(*) n FROM orders WHERE created_at >= datetime('now','-7 days')"),
    gmv: await one("SELECT COALESCE(SUM(total),0) n FROM orders WHERE status NOT IN ('cancelled','refunded')"),
    rfqs: await one("SELECT COUNT(*) n FROM rfqs WHERE status='open'"),
    views30: await one("SELECT COUNT(*) n FROM page_views WHERE day >= date('now','-30 days')"),
  };
  const by = (await db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status ORDER BY n DESC').all<{ status: string; n: number }>()).results ?? [];
  const au = await recentAudit(c, 10);
  const user = c.get('user'), csrf = c.get('csrf');
  return c.html(adminPage({ title: 'Dashboard', active: '/admin', user, csrf, flash: flash(c), body: dashboardView(s, by, au, csrf, !!user?.is_super) }));
});

async function recentAudit(c: C, n: number, offset = 0): Promise<AuditRow[]> {
  try {
    return (await c.env.DB.prepare('SELECT a.id, u.username AS actor, a.action, a.target_type, a.target_id, a.detail, a.created_at FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT ? OFFSET ?')
      .bind(n, offset).all<AuditRow>()).results ?? [];
  } catch { return []; }
}

app.get('/admin/audit', async (c) => {
  const page = pageOf(c);
  const rows = await recentAudit(c, PAGE + 1, (page - 1) * PAGE);
  return c.html(adminPage({ title: 'Audit log', active: '/admin/audit', user: c.get('user'), csrf: c.get('csrf'),
    body: html`${auditTable(rows.slice(0, PAGE))}${pager('/admin/audit', page, rows.length > PAGE)}` }));
});

// ---------- vendors ----------
app.get('/admin/vendors', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const verified = c.req.query('verified') ?? '', status = c.req.query('status') ?? '';
  const page = pageOf(c);
  const where: string[] = [], b: unknown[] = [];
  if (q) { where.push('(LOWER(v.company_name) LIKE ? OR v.slug LIKE ? OR LOWER(u.email) LIKE ?)'); const l = like(q.toLowerCase()); b.push(l, l, l); }
  if (verified === '0' || verified === '1') { where.push('v.verified=?'); b.push(Number(verified)); }
  if (status === 'active' || status === 'suspended') { where.push('v.status=?'); b.push(status); }
  const rows = (await c.env.DB.prepare(`SELECT v.id, v.slug, v.company_name, v.country, v.verified, v.status, v.approval_status, v.created_at, u.email,
      (SELECT COUNT(*) FROM products p WHERE p.vendor_id=v.id) AS products FROM vendors v JOIN users u ON u.id=v.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.id DESC LIMIT ? OFFSET ?`)
    .bind(...b, PAGE + 1, (page - 1) * PAGE).all<VendorRow>()).results ?? [];
  const qs = new URLSearchParams({ ...(q && { q }), ...(verified && { verified }), ...(status && { status }) }).toString();
  const csrf = c.get('csrf');
  return c.html(adminPage({ title: 'Vendors', active: '/admin/vendors', user: c.get('user'), csrf, flash: flash(c), error: c.req.query('err'),
    body: vendorsView(rows.slice(0, PAGE), q, { verified, status }, csrf, pager('/admin/vendors' + (qs ? '?' + qs : ''), page, rows.length > PAGE), !!c.get('user')?.is_super) }));
});

app.post('/admin/vendors/:id/verify', async (c) => {
  if (!(await post(c))) return bad(c);
  const id = num(c.req.param('id'));
  if (!id) return c.notFound();
  await c.env.DB.prepare('UPDATE vendors SET verified = 1 - verified WHERE id=?').bind(id).run();
  const v = await c.env.DB.prepare('SELECT verified FROM vendors WHERE id=?').bind(id).first<{ verified: number }>();
  await audit(c, v?.verified ? 'vendor.verify' : 'vendor.unverify', 'vendor', id);
  return back(c, '/admin/vendors', v?.verified ? 'Vendor verified' : 'Verification badge removed');
});

app.post('/admin/vendors/:id/suspend', async (c) => {
  if (!(await post(c))) return bad(c);
  const id = num(c.req.param('id'));
  if (!id) return c.notFound();
  await c.env.DB.prepare("UPDATE vendors SET status = CASE status WHEN 'active' THEN 'suspended' ELSE 'active' END WHERE id=?").bind(id).run();
  const v = await c.env.DB.prepare('SELECT status FROM vendors WHERE id=?').bind(id).first<{ status: string }>();
  await audit(c, v?.status === 'suspended' ? 'vendor.suspend' : 'vendor.unsuspend', 'vendor', id);
  return back(c, '/admin/vendors', `Vendor is now ${v?.status}`);
});

// ---------- products ----------
app.get('/admin/products', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const status = c.req.query('status') ?? '';
  const page = pageOf(c);
  const where: string[] = [], b: unknown[] = [];
  if (q) { where.push('LOWER(p.title) LIKE ?'); b.push(like(q.toLowerCase())); }
  if (['active', 'draft', 'archived'].includes(status)) { where.push('p.status=?'); b.push(status); }
  const rows = (await c.env.DB.prepare(`SELECT p.id, p.title, p.status, p.base_price, p.sold_count, v.company_name, v.slug, c.name AS category
      FROM products p JOIN vendors v ON v.id=p.vendor_id LEFT JOIN categories c ON c.id=p.category_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT ? OFFSET ?`)
    .bind(...b, PAGE + 1, (page - 1) * PAGE).all<ProductRow>()).results ?? [];
  const qs = new URLSearchParams({ ...(q && { q }), ...(status && { status }) }).toString();
  const csrf = c.get('csrf');
  return c.html(adminPage({ title: 'Products', active: '/admin/products', user: c.get('user'), csrf, flash: flash(c),
    body: productsView(rows.slice(0, PAGE), q, status, csrf, pager('/admin/products' + (qs ? '?' + qs : ''), page, rows.length > PAGE)) }));
});

for (const [verb, to] of [['archive', 'archived'], ['restore', 'active']] as const) {
  app.post(`/admin/products/:id/${verb}`, async (c) => {
    if (!(await post(c))) return bad(c);
    const id = num(c.req.param('id'));
    if (!id) return c.notFound();
    await c.env.DB.prepare('UPDATE products SET status=? WHERE id=?').bind(to, id).run();
    await audit(c, `product.${verb}`, 'product', id);
    try { await c.env.EVENTS.send({ type: 'product.upsert', productId: id }); } catch { /* queue unavailable locally */ }
    return back(c, '/admin/products', `Product ${to}`);
  });
}

// ---------- orders ----------
app.get('/admin/orders', async (c) => {
  const status = c.req.query('status') ?? '';
  const page = pageOf(c);
  const valid = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded'].includes(status);
  const rows = (await c.env.DB.prepare(`SELECT o.id, o.status, o.payment_status, o.total, o.created_at, u.username AS buyer, v.company_name
      FROM orders o JOIN users u ON u.id=o.buyer_id JOIN vendors v ON v.id=o.vendor_id
      ${valid ? 'WHERE o.status=?' : ''} ORDER BY o.id DESC LIMIT ? OFFSET ?`)
    .bind(...(valid ? [status] : []), PAGE + 1, (page - 1) * PAGE).all<OrderRow>()).results ?? [];
  return c.html(adminPage({ title: 'Orders', active: '/admin/orders', user: c.get('user'), csrf: c.get('csrf'),
    body: ordersView(rows.slice(0, PAGE), valid ? status : '', pager('/admin/orders' + (valid ? '?status=' + status : ''), page, rows.length > PAGE)) }));
});

// ---------- categories ----------
async function catRows(c: C): Promise<CatRow[]> {
  return (await c.env.DB.prepare(`SELECT c.id, c.slug, c.name, c.parent_id, COALESCE(c.sort,0) AS sort,
    (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id) AS products FROM categories c ORDER BY c.sort, c.name`).all<CatRow>()).results ?? [];
}
app.get('/admin/categories', async (c) => {
  const csrf = c.get('csrf');
  return c.html(adminPage({ title: 'Categories', active: '/admin/categories', user: c.get('user'), csrf, flash: flash(c), body: categoriesView(await catRows(c), csrf) }));
});

app.post('/admin/categories', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const name = (f.name ?? '').trim().slice(0, 80);
  if (!name) return back(c, '/admin/categories', 'Name is required');
  const slug = slugify((f.slug || name).trim());
  const parent = num(f.parent_id);
  try {
    const r = await c.env.DB.prepare('INSERT INTO categories (slug, name, parent_id, sort) VALUES (?,?,?,0)').bind(slug, name, parent).run();
    await audit(c, 'category.create', 'category', r.meta.last_row_id ?? slug, name);
  } catch { return back(c, '/admin/categories', 'Slug already exists'); }
  await Promise.all([c.env.KV.delete('cache:top_categories'), c.env.KV.delete('cache:api_categories')]).catch(() => {});
  return back(c, '/admin/categories', 'Category added');
});

app.post('/admin/categories/:id/update', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const id = num(c.req.param('id'));
  const name = (f.name ?? '').trim().slice(0, 80);
  if (!id || !name) return back(c, '/admin/categories', 'Invalid input');
  await c.env.DB.prepare('UPDATE categories SET name=?, sort=? WHERE id=?').bind(name, num(f.sort) ?? 0, id).run();
  await audit(c, 'category.update', 'category', id, name);
  return back(c, '/admin/categories', 'Saved');
});

app.post('/admin/categories/:id/delete', async (c) => {
  if (!(await post(c))) return bad(c);
  const id = num(c.req.param('id'));
  if (!id) return c.notFound();
  const used = await c.env.DB.prepare('SELECT (SELECT COUNT(*) FROM products WHERE category_id=?) + (SELECT COUNT(*) FROM categories WHERE parent_id=?) AS n').bind(id, id).first<{ n: number }>();
  if ((used?.n ?? 0) > 0) return back(c, '/admin/categories', 'Cannot delete: category has products or sub-categories');
  await c.env.DB.prepare('DELETE FROM categories WHERE id=?').bind(id).run();
  await audit(c, 'category.delete', 'category', id);
  return back(c, '/admin/categories', 'Category deleted');
});

export default app;
