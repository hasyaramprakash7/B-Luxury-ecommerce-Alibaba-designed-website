// Public vendor storefront: /:slug, /:slug/products[/:categorySlug], /profile, /custom, /contact, /reviews. Mounted LAST.
import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import type { AppEnv } from '../types';
import { RESERVED } from '../lib/reserved';
import { pendingStorePage, previewBannerHtml } from '../views/admin/banner';
import { PRODUCT_CARD_SELECT, imgUrl, categoryIcon, type ProductCardData } from '../views/ui';
import { html, raw, esc } from '../lib/html';
import { layout } from '../views/layout';
import { cartPage } from '../views/buyer/cart';
import { cartGroupsFor } from './buyer';
import { productPage } from './market';
import { getRoot } from '../lib/root';
import { searchWords, bestMatch, type TextMatch } from '../lib/search';
import { letterIconPng } from '../lib/lettericon';
import { skinLinks, skinPath, authArt, authBrand } from '../lib/storeskin';
import { storeBar, storeFooter, vendorPalette } from '../views/layout';
import {
  accent, customAccent,
  shell, homePage, productsPage, profilePage, customPage, contactPage, reviewsPage, unavailablePage,
  type Ctx, type StoreVendor, type CatCount, type ReviewRow,
} from '../views/store/pages';

type C = Context<AppEnv>;
const app = new Hono<AppEnv>();
const PAGE = 24;
const CTX = new WeakMap<Request, Ctx>();
/** Requests where an unapproved store is shown as a preview (owner / admins only); value = approval status. */
const PREVIEW = new WeakMap<Request, string>();

/** Resolve the vendor for :slug or fall through (next) so other routes / 404 keep working. */
async function resolve(c: C, next: Next) {
  if (CTX.has(c.req.raw)) return next();
  const slug = (c.req.param('slug') ?? '').toLowerCase();
  if (!slug || RESERVED.has(slug) || slug.includes('.') || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return next();
  const v = await c.env.DB.prepare('SELECT * FROM vendors WHERE slug = ?').bind(slug).first<StoreVendor>();
  if (!v) return next();
  if (v.status !== 'active') return c.html(unavailablePage(c.get('user'), c.get('csrf')), 404);
  const me = c.get('user');
  const approval = (v as StoreVendor & { approval_status?: string }).approval_status ?? 'approved';
  if (approval !== 'approved') {
    const canPreview = !!me && (me.role === 'admin' || me.vendor?.id === v.id);
    if (!canPreview) {
      c.header('X-Robots-Tag', 'noindex, nofollow');
      c.header('Cache-Control', 'no-store');
      return c.html(pendingStorePage(me, c.get('csrf'), v.company_name), 404);
    }
    PREVIEW.set(c.req.raw, approval);
  }
  const db = c.env.DB;
  const [cats, pc, cc] = await Promise.all([
    db.prepare(`SELECT c.slug, c.name, COUNT(*) n FROM products p JOIN categories c ON c.id=p.category_id WHERE p.vendor_id=? AND p.status='active' GROUP BY c.id ORDER BY n DESC, c.name LIMIT 30`).bind(v.id).all<CatCount>(),
    db.prepare("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status='active'").bind(v.id).first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status='active' AND customizable=1").bind(v.id).first<{ n: number }>(),
  ]);
  const user = c.get('user');
  CTX.set(c.req.raw, { v, origin: new URL(c.req.url).origin, csrf: c.get('csrf'), user, cats: cats.results, productCount: pc?.n ?? 0, customCount: cc?.n ?? 0 });
  // count the visit (skip the owner's own views)
  if (!(user?.vendor && user.vendor.id === v.id) && !/\/(manifest\.webmanifest|icon\.svg|cart)$/.test(new URL(c.req.url).pathname)) {
    const p = db.prepare('INSERT INTO page_views (vendor_id, product_id) VALUES (?, NULL)').bind(v.id).run().catch(() => {});
    try { c.executionCtx.waitUntil(p); } catch { await p; }
  }
  c.header('Cache-Control', 'private, no-cache');
  await next();
  const pv = PREVIEW.get(c.req.raw);
  if ((c.res.headers.get('content-type') || '').includes('text/html') && !new URL(c.req.url).pathname.includes('/x/')) {
    let text = skinLinks(await c.res.text(), v.slug);
    const headers = new Headers(c.res.headers);
    headers.delete('content-length');
    if (pv) { headers.set('X-Robots-Tag', 'noindex, nofollow'); text = text.replace(/<body[^>]*>/, (m) => m + previewBannerHtml(pv)); }
    c.res = new Response(text, { status: c.res.status, headers });
  }
}
const ctx = (c: C) => CTX.get(c.req.raw)!;
app.use('/:slug', resolve);
app.use('/:slug/*', resolve);

const APPROVED = (c: C) => (PREVIEW.has(c.req.raw) ? '1=1' : "v.approval_status='approved'");
const SELECT = (c: C, extra = '') => `SELECT ${PRODUCT_CARD_SELECT} FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.vendor_id=? AND p.status='active' AND v.status='active' AND ${APPROVED(c)} ${extra}`;
const intOr = (s: unknown, d: number) => { const n = parseInt(String(s ?? ''), 10); return Number.isFinite(n) && n > 0 ? n : d; };

const home = async (c: C) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const db = c.env.DB;
  const [featured, newest, custom] = await Promise.all([
    db.prepare(SELECT(c, 'ORDER BY p.sold_count DESC, p.id DESC LIMIT 8')).bind(x.v.id).all<ProductCardData>(),
    db.prepare(SELECT(c, 'ORDER BY p.id DESC LIMIT 4')).bind(x.v.id).all<ProductCardData>(),
    db.prepare(SELECT(c, 'AND p.customizable=1 ORDER BY p.sold_count DESC LIMIT 4')).bind(x.v.id).all<ProductCardData>(),
  ]);
  return c.html(homePage(x, featured.results, newest.results, custom.results));
};
// the app's scope is /<slug>/ : a page at /<slug> would show Chrome's out-of-app bar
app.get('/:slug', (c) => { const x = CTX.get(c.req.raw); if (!x) return c.notFound(); const u = new URL(c.req.url); return c.redirect('/' + x.v.slug + '/' + u.search, 301); });
app.get('/:slug/', home);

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
  const countWith = async (m?: TextMatch) => (await db.prepare(`SELECT COUNT(*) n FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.vendor_id=? AND p.status='active' AND v.status='active' AND ${APPROVED(c)} ${extra}${m ? ' AND ' + m.where : ''}`)
    .bind(...binds, ...(m ? m.params : [])).first<{ n: number }>())?.n ?? 0;
  // word search: every word first, then any word, then typo slack, so similar products show instead of nothing
  let words = searchWords(q); if (q && !words.length) words = [q.toLowerCase().slice(0, 30)];
  const best = words.length ? await bestMatch(db, words, countWith, x.v.id) : { match: undefined, total: await countWith() };
  const m = best.match, total = best.total;
  const order = { popular: 'p.sold_count DESC, p.id DESC', new: 'p.id DESC', price_asc: 'p.base_price ASC', price_desc: 'p.base_price DESC' }[sort];
  const rows = (await db.prepare(SELECT(c, `${extra}${m ? ' AND ' + m.where : ''} ORDER BY ${m && sort === 'popular' ? m.score + ' DESC, ' : ''}${order} LIMIT ? OFFSET ?`))
    .bind(...binds, ...(m ? m.params : []), ...(m && sort === 'popular' ? m.scoreParams : []), PAGE, (pg - 1) * PAGE).all<ProductCardData>()).results;
  return c.html(productsPage(x, { products: rows, total, page: pg, pages: Math.ceil(total / PAGE), q, sort, category, similar: !!m && m.level > 0 && total > 0 }));
}
app.get('/:slug/products', async (c) => { if (!CTX.get(c.req.raw)) return c.notFound(); return (await listProducts(c)) ?? c.notFound(); });
app.get('/:slug/products/:categorySlug', async (c) => { if (!CTX.get(c.req.raw)) return c.notFound(); return (await listProducts(c, c.req.param('categorySlug').toLowerCase().slice(0, 60))) ?? c.notFound(); });

/* ---- the vendor's own installable app: manifest + icon, scoped to /<slug>/ ---- */
app.get('/:slug/manifest.webmanifest', (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const v = x.v, b = '/' + v.slug + '/';
  const ext = (v.logo_key || '').split('.').pop()?.toLowerCase() ?? '';
  const mime = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' } as Record<string, string>)[ext];
  const icons = [192, 512].map((n) => ({ src: `${b}icons/${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' }));
  const short = v.company_name.length > 14 ? v.company_name.slice(0, 13).trimEnd() + '…' : v.company_name;
  const body = {
    id: b + '?app=store', name: v.company_name, short_name: short,
    description: (v.tagline || v.description || `Shop ${v.company_name} on B Luxury`).replace(/\s+/g, ' ').slice(0, 200),
    lang: 'en', dir: 'ltr', start_url: b + '?source=pwa', scope: b, display: 'standalone', display_override: ['standalone'], prefer_related_applications: false,
    orientation: 'any', theme_color: accent(v), background_color: '#ffffff', categories: ['shopping', 'business'], icons,
    shortcuts: [
      { name: 'All products', url: b + 'products?source=pwa' },
      { name: 'Cart', url: b + 'cart?source=pwa' },
      { name: 'Contact', url: b + 'contact?source=pwa' },
    ],
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
});
/* PNG app icons (Chrome only installs a standalone app, with no browser bar, when real PNG icons exist) */
app.get('/:slug/icons/:file', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const m = /^(192|512)\.png$/.exec(c.req.param('file')); if (!m) return c.notFound();
  const size = Number(m[1]), v = x.v, origin = new URL(c.req.url).origin;
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' };
  const images = c.env.IMAGES, root = getRoot();
  const raster = async (src: ReadableStream | Blob, pad: boolean) => {
    const st = src instanceof Blob ? src.stream() : src;
    const r = await images!.input(st).transform({ width: size, height: size, fit: pad ? 'pad' : 'cover', background: '#ffffff' }).output({ format: 'image/png' });
    return r.response();
  };
  if (images) {
    try {
      if (v.logo_key && root) {
        const lr = await root.fetch(new Request(origin + imgUrl(v.logo_key)), c.env, c.executionCtx);
        if (lr.ok && lr.body) { const out = await raster(lr.body, true); return new Response(out.body, { headers }); }
      }
    } catch { /* fall through to the letter icon */ }
  }
  return new Response(await letterIconPng((v.company_name || '?').slice(0, 1), accent(v), size), { headers });
});

app.get('/:slug/icon.svg', (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const ch = esc((x.v.company_name || '?').slice(0, 1).toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${accent(x.v)}"/><rect x="14" y="14" width="484" height="484" rx="100" fill="none" stroke="#f1c56c" stroke-width="6"/><text x="256" y="332" font-family="Georgia,serif" font-size="260" font-weight="700" text-anchor="middle" fill="#f1c56c">${ch}</text></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' } });
});

/* ---- full-store pages: product detail and the vendor's own cart, inside the store's chrome ---- */
app.get('/:slug/product/:id', async (c) => {
  if (!CTX.get(c.req.raw)) return c.notFound();
  return productPage(c, c.req.param('id'), { slug: ctx(c).v.slug });
});
app.get('/:slug/cart', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const groups = (await cartGroupsFor(c)).filter((g) => g.vendor.id === x.v.id);
  const others = (await cartGroupsFor(c)).filter((g) => g.vendor.id !== x.v.id).reduce((n, g) => n + g.units, 0);
  const msg = c.req.query('msg'), err = c.req.query('err');
  c.header('Cache-Control', 'no-store');
  const body = html`<div class="st" ${customAccent(x.v) ? raw(`style="--brand:${esc(customAccent(x.v)!)}"`) : ''}>
    ${msg ? html`<div class="container"><div class="alert alert-ok" role="status" data-flash="ok">${msg}</div></div>` : ''}
    ${err ? html`<div class="container"><div class="alert alert-error" role="alert">${err}</div></div>` : ''}
    ${cartPage(groups, x.csrf)}
    ${others ? html`<div class="container"><p class="muted small">You also have ${others} item${others > 1 ? 's' : ''} from other suppliers. <a href="/cart">View full B Luxury cart</a></p></div>` : ''}
  </div>`;
  return c.html(layout({
    title: `Cart — ${x.v.company_name}`, body, user: x.user, csrf: x.csrf, chrome: 'store', themeColor: customAccent(x.v) ?? undefined,
    store: { slug: x.v.slug, name: x.v.company_name, logo: x.v.logo_key ? imgUrl(x.v.logo_key) : null },
    head: raw('<link rel="stylesheet" href="/css/store.css"><link rel="stylesheet" href="/css/buyer.css">'), scripts: ['/js/seller.js', '/js/buyer.js'],
  }));
});

/* ---- shared pages (login, account, orders, checkout, messages...) rendered INSIDE the vendor app: /<slug>/x/<page> ---- */
app.all('/:slug/x/*', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const root = getRoot(); if (!root) return c.notFound();
  const v = x.v, slug = v.slug, u = new URL(c.req.url);
  let target = u.pathname.slice(('/' + slug + '/x').length) || '/';
  if (/^\/(seller|admin|api)(\/|$)/.test(target)) return c.notFound();
  let search = u.search;
  if (c.req.method === 'GET' && (target === '/login' || target === '/signup') && !u.searchParams.get('next')) search = (search ? search + '&' : '?') + 'next=' + encodeURIComponent('/' + slug);
  // Messages tab of a vendor app opens straight into the chat with this vendor (the owner still sees their inbox)
  if (c.req.method === 'GET' && target === '/messages' && x.user?.vendor?.id !== v.id) { target = '/messages/start'; search = '?vendor=' + v.id; }
  if (c.req.method === 'GET' && ['/orders', '/messages', '/wishlist'].includes(target)) search = (search ? search + '&' : '?') + 'shop=' + slug;
  const headers = new Headers(c.req.raw.headers);
  headers.set('x-bl-store', slug); // this store's own sign-in (see appStore in lib/session)
  const init: RequestInit = { method: c.req.method, headers, redirect: 'manual' };
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') init.body = await c.req.raw.arrayBuffer();
  const res = await root.fetch(new Request(u.origin + target + search, init), c.env, c.executionCtx);
  const out = new Headers(res.headers);
  out.set('Cache-Control', 'no-store');
  out.set('X-Robots-Tag', 'noindex, nofollow');
  if (res.status >= 300 && res.status < 400) {
    const loc = out.get('location');
    if (loc) { try { const lu = new URL(loc, u.origin); if (lu.origin === u.origin) out.set('location', skinPath(lu.pathname, slug) + lu.search + lu.hash); } catch { /* keep */ } }
    return new Response(null, { status: res.status, headers: out });
  }
  if (!(out.get('content-type') || '').includes('text/html')) return new Response(res.body, { status: res.status, headers: out });
  out.delete('content-length');
  const store = { slug, name: v.company_name, logo: v.logo_key ? imgUrl(v.logo_key) : null };
  const o = { title: '', body: '', user: x.user, csrf: x.csrf, store };
  let h = skinLinks(await res.text(), slug).replace(/B Luxury/g, () => esc(v.company_name));
  if (/^\/messages\/\d+/.test(target) && x.user?.vendor?.id !== v.id) h = h.replace(/<a[^>]*href="[^"]*\/x\/messages"[^>]*>(?:(?!<\/a>)[\s\S])*?All messages[\s\S]*?<\/a>/, '');
  h = h.replace(/<!--bl:hdr-->[\s\S]*?<!--\/bl:hdr-->/, () => storeBar(o)).replace(/<!--bl:ftr-->[\s\S]*?<!--\/bl:ftr-->/, () => storeFooter(o));
  const icon = `/${slug}/icons/192.png`;
  h = h.replace(/<link rel="manifest"[^>]*>/, `<link rel="manifest" href="/${slug}/manifest.webmanifest">`)
    .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${esc(icon)}">`).replace(/<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="${esc(icon)}">`)
    .replace(/<title>([^<]*)<\/title>/, (_m, t) => `<title>${String(t).replace(/\s*[|—-]\s*B Luxury\s*$/, '')}</title>`)
    .replace(/data-app="[a-z]+"/, `data-app="store" data-store="${esc(slug)}" data-store-name="${esc(v.company_name)}"`)
    .replace('</head>', `${customAccent(v) ? vendorPalette(customAccent(v)!) : ''}</head>`);
  if (h.includes('auth-split')) {
    h = h.replace(/<aside class="auth-art"[\s\S]*?<\/aside>/, () => authArt(store)).replace(/<a class="auth-brand"[\s\S]*?<\/a>/, () => authBrand(store));
    const alt = target === '/signup'
      ? `Already have an account? <a href="/${slug}/x/login?next=${encodeURIComponent('/' + slug)}">Sign in</a>`
      : `New to ${esc(v.company_name)}? <a href="/${slug}/x/signup?next=${encodeURIComponent('/' + slug)}">Create an account</a>`;
    h = h.replace(/<p class="auth-alt">[\s\S]*?<\/p>/, () => `<p class="auth-alt">${alt}</p>`);
  }
  return new Response(h, { status: res.status, headers: out });
});


app.get('/:slug/categories', (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const b = '/' + x.v.slug;
  const body = html`<section class="section"><div class="section-head"><h2>Categories</h2><a href="${b}/products">All ${x.productCount} products &rsaquo;</a></div>
    ${x.cats.length ? html`<div class="cat-icons cat-icons-lg">${x.cats.map((k) => html`<a class="cat-ic" href="${b}/products/${k.slug}"><span class="ci">${categoryIcon(k.slug)}</span><span>${k.name}</span><em class="muted small">${k.n} item${k.n === 1 ? '' : 's'}</em></a>`)}</div>` : html`<div class="st-empty"><p>No categories yet.</p></div>`}</section>`;
  return c.html(shell(x, { tab: 'products', title: 'Categories — ' + x.v.company_name, body }));
});
app.get('/:slug/profile', (c) => { const x = CTX.get(c.req.raw); return x ? c.html(profilePage(x)) : c.notFound(); });
app.get('/:slug/contact', (c) => { const x = CTX.get(c.req.raw); return x ? c.html(contactPage(x)) : c.notFound(); });
app.get('/:slug/custom', async (c) => {
  const x = CTX.get(c.req.raw); if (!x) return c.notFound();
  const rows = (await c.env.DB.prepare(SELECT(c, 'AND p.customizable=1 ORDER BY p.sold_count DESC LIMIT 8')).bind(x.v.id).all<ProductCardData>()).results;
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
