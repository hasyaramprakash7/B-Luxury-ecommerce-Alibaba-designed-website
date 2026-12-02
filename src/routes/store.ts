// Public vendor storefront: /:slug, /:slug/products[/:categorySlug], /profile, /custom, /contact, /reviews. Mounted LAST.
import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import type { AppEnv } from '../types';
import { RESERVED } from '../lib/reserved';
import { PRODUCT_CARD_SELECT, type ProductCardData } from '../views/ui';
import {
  homePage, productsPage, profilePage, customPage, contactPage, reviewsPage, unavailablePage,
  type Ctx, type StoreVendor, type CatCount, type ReviewRow,
} from '../views/store/pages';

type C = Context<AppEnv>;
const app = new Hono<AppEnv>();
const PAGE = 24;
const CTX = new WeakMap<Request, Ctx>();

/** Resolve the vendor for :slug or fall through (next) so other routes / 404 keep working. */
async function resolve(c: C, next: Next) {
  if (CTX.has(c.req.raw)) return next();
  const slug = (c.req.param('slug') ?? '').toLowerCase();
  if (!slug || RESERVED.has(slug) || slug.includes('.') || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return next();
  const v = await c.env.DB.prepare('SELECT * FROM vendors WHERE slug = ?').bind(slug).first<StoreVendor>();
  if (!v) return next();
  if (v.status !== 'active') return c.html(unavailablePage(c.get('user'), c.get('csrf')), 404);
  const db = c.env.DB;
  const [cats, pc, cc] = await Promise.all([
    db.prepare(`SELECT c.slug, c.name, COUNT(*) n FROM products p JOIN categories c ON c.id=p.category_id WHERE p.vendor_id=? AND p.status='active' GROUP BY c.id ORDER BY n DESC, c.name LIMIT 30`).bind(v.id).all<CatCount>(),
    db.prepare("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status='active'").bind(v.id).first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status='active' AND customizable=1").bind(v.id).first<{ n: number }>(),
  ]);
  const user = c.get('user');
  CTX.set(c.req.raw, { v, origin: new URL(c.req.url).origin, csrf: c.get('csrf'), user, cats: cats.results, productCount: pc?.n ?? 0, customCount: cc?.n ?? 0 });
  // count the visit (skip the owner's own views)
  if (!(user?.vendor && user.vendor.id === v.id)) {
    const p = db.prepare('INSERT INTO page_views (vendor_id, product_id) VALUES (?, NULL)').bind(v.id).run().catch(() => {});
    try { c.executionCtx.waitUntil(p); } catch { await p; }
  }
  c.header('Cache-Control', 'private, no-cache');
  return next();
}
const ctx = (c: C) => CTX.get(c.req.raw)!;
app.use('/:slug', resolve);
app.use('/:slug/*', resolve);

const SELECT = (extra = '') => `SELECT ${PRODUCT_CARD_SELECT} FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.vendor_id=? AND p.status='active' AND v.status='active' ${extra}`;
const intOr = (s: unknown, d: number) => { const n = parseInt(String(s ?? ''), 10); return Number.isFinite(n) && n > 0 ? n : d; };

app.get('/:slug', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const db = c.env.DB;
  const [featured, newest] = await Promise.all([
    db.prepare(SELECT('ORDER BY p.sold_count DESC, p.id DESC LIMIT 8')).bind(x.v.id).all<ProductCardData>(),
    db.prepare(SELECT('ORDER BY p.id DESC LIMIT 4')).bind(x.v.id).all<ProductCardData>(),
  ]);
  return c.html(homePage(x, featured.results, newest.results));
});

async function listProducts(c: C, categorySlug?: string) {
  const x = ctx(c), db = c.env.DB;
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const sort = ['popular', 'new', 'price_asc', 'price_desc'].includes(c.req.query('sort') ?? '') ? c.req.query('sort')! : 'popular';
  const pg = intOr(c.req.query('page'), 1);
  let category: { slug: string; name: string } | null = null;
  const binds: unknown[] = [x.v.id];
  let extra = '';
  if (categorySlug) {
    category = await db.prepare('SELECT slug, name FROM categories WHERE slug=?').bind(categorySlug).first<{ slug: string; name: string }>();
    if (!category) return null;
    extra += ` AND p.category_id IN (SELECT id FROM categories WHERE slug=? OR parent_id=(SELECT id FROM categories WHERE slug=?))`; binds.push(categorySlug, categorySlug);
  } else if (c.req.query('category')) {
    const slug = c.req.query('category')!.slice(0, 60);
    category = await db.prepare('SELECT slug, name FROM categories WHERE slug=?').bind(slug).first<{ slug: string; name: string }>();
    if (category) { extra += ` AND p.category_id IN (SELECT id FROM categories WHERE slug=? OR parent_id=(SELECT id FROM categories WHERE slug=?))`; binds.push(slug, slug); }
  }
  if (q) { extra += ` AND (p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')`; const l = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%'; binds.push(l, l); }
  const order = { popular: 'p.sold_count DESC, p.id DESC', new: 'p.id DESC', price_asc: 'p.base_price ASC', price_desc: 'p.base_price DESC' }[sort];
  const total = (await db.prepare(`SELECT COUNT(*) n FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.vendor_id=? AND p.status='active' AND v.status='active' ${extra}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
  const rows = (await db.prepare(SELECT(`${extra} ORDER BY ${order} LIMIT ? OFFSET ?`)).bind(...binds, PAGE, (pg - 1) * PAGE).all<ProductCardData>()).results;
  return c.html(productsPage(x, { products: rows, total, page: pg, pages: Math.ceil(total / PAGE), q, sort, category }));
}
app.get('/:slug/products', async (c) => { if (!CTX.get(c.req.raw)) return c.notFound(); return (await listProducts(c)) ?? c.notFound(); });
app.get('/:slug/products/:categorySlug', async (c) => { if (!CTX.get(c.req.raw)) return c.notFound(); return (await listProducts(c, c.req.param('categorySlug').toLowerCase().slice(0, 60))) ?? c.notFound(); });

app.get('/:slug/profile', (c) => { const x = CTX.get(c.req.raw); return x ? c.html(profilePage(x)) : c.notFound(); });
app.get('/:slug/contact', (c) => { const x = CTX.get(c.req.raw); return x ? c.html(contactPage(x)) : c.notFound(); });
app.get('/:slug/custom', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const rows = (await c.env.DB.prepare(SELECT('AND p.customizable=1 ORDER BY p.sold_count DESC LIMIT 8')).bind(x.v.id).all<ProductCardData>()).results;
  return c.html(customPage(x, rows));
});
app.get('/:slug/reviews', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const db = c.env.DB, pg = intOr(c.req.query('page'), 1), size = 20;
  const agg = await db.prepare('SELECT COUNT(*) n, COALESCE(AVG(rating),0) a FROM reviews WHERE vendor_id=?').bind(x.v.id).first<{ n: number; a: number }>();
  const rows = (await db.prepare(`SELECT r.rating, r.body, r.created_at, r.product_id, p.title product, COALESCE(u.full_name, u.username) author
    FROM reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.user_id WHERE r.vendor_id=? ORDER BY r.id DESC LIMIT ? OFFSET ?`).bind(x.v.id, size, (pg - 1) * size).all<ReviewRow>()).results;
  const masked = rows.map((r) => ({ ...r, author: r.author ? r.author.slice(0, 1) + '***' + r.author.slice(-1) : 'Buyer' }));
  return c.html(reviewsPage(x, { rows: masked, total: agg?.n ?? 0, avg: agg?.a ?? 0, page: pg, pages: Math.ceil((agg?.n ?? 0) / size) }));
});

export default app;
