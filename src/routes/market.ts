// A2 owns. Public marketplace pages: home, categories, search, product, suppliers, compare, static, suggest.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { usd } from '../types';
import { html, raw, SafeHtml } from '../lib/html';
import { layout, type LayoutOpts } from '../views/layout';
import { customAccent } from '../views/store/pages';
import { searchWords, textMatch, typoMatch, bestMatch, type TextMatch } from '../lib/search';
import {
  icon, categoryIcon, imgUrl, productCard, supplierCard, ratingStars, priceTierTable, breadcrumb, pagination, emptyState, productUrl, slugText,
  PRODUCT_CARD_SELECT, PRODUCT_CARD_FROM, PRODUCT_VISIBLE, TA_POINTS,
  type ProductCardData, type SupplierCardData, type Tier,
} from '../views/ui';

const app = new Hono<AppEnv>();
type C = Context<AppEnv>;

const render = (c: C, o: Omit<LayoutOpts, 'user' | 'csrf'>, status: 200 | 404 = 200) =>
  c.html(layout({ ...o, user: c.get('user'), csrf: c.get('csrf') }), status);

const int = (v: string | undefined, def: number, min = 0, max = 1e9) => {
  const n = parseInt(v || '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const like = (s: string) => '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
/** Search words of a query; a query made only of small words is searched as typed. */
const queryWords = (q: string) => { const w = searchWords(q); return w.length || !q.trim() ? w : [q.trim().toLowerCase().slice(0, 30)]; };
const safeJson = <T,>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const yearsOf = (y?: number | null) => (y ? Math.max(0, new Date().getFullYear() - y) : 0);

function href(base: string, params: Record<string, string | undefined>, patch: Record<string, string | null | undefined> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...patch })) if (v != null && v !== '' && k !== 'page') p.set(k, v);
  const s = p.toString();
  return base + (s ? '?' + s : '');
}

interface Cat { id: number; slug: string; name: string; parent_id: number | null; icon: string | null; sort: number | null; children?: Cat[] }
async function loadCategories(db: D1Database): Promise<Cat[]> {
  const r = await db.prepare('SELECT id, slug, name, parent_id, icon, sort FROM categories ORDER BY sort, name').all<Cat>();
  const all = r.results;
  const top = all.filter((c) => !c.parent_id);
  for (const t of top) t.children = all.filter((c) => c.parent_id === t.id);
  return top;
}

async function fetchCards(db: D1Database, where: string, params: unknown[], order: string, limit: number, offset = 0, orderParams: unknown[] = []) {
  const r = await db.prepare(`SELECT ${PRODUCT_CARD_SELECT} ${PRODUCT_CARD_FROM} WHERE ${PRODUCT_VISIBLE} ${where ? 'AND ' + where : ''} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(...params, ...orderParams, limit, offset).all<ProductCardData>();
  return r.results;
}

const SUPPLIER_SELECT = `SELECT v.id, v.slug, v.company_name, v.logo_key, v.country, v.city, v.year_established, v.verified, v.trade_assurance, v.rating, v.rating_count,
  v.response_hours, v.on_time_rate, v.main_categories, v.business_type, v.employees,
  (SELECT COUNT(*) FROM products p WHERE p.vendor_id=v.id AND p.status='active') AS product_count FROM vendors v WHERE v.status='active' AND v.approval_status='approved'`;

async function withThumbs(db: D1Database, rows: SupplierCardData[]): Promise<SupplierCardData[]> {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const res = await db.prepare(`SELECT p.vendor_id, (SELECT r2_key FROM product_images i WHERE i.product_id=p.id ORDER BY i.sort, i.id LIMIT 1) AS k
    FROM products p WHERE p.status='active' AND p.vendor_id IN (${ids.map(() => '?').join(',')}) ORDER BY p.sold_count DESC LIMIT 300`).bind(...ids).all<{ vendor_id: number; k: string | null }>();
  const map = new Map<number, string[]>();
  for (const r of res.results) if (r.k) { const a = map.get(r.vendor_id) || []; if (a.length < 3) a.push(r.k); map.set(r.vendor_id, a); }
  return rows.map((r) => ({ ...r, thumbs: map.get(r.id) || [] }));
}

const grid = (cards: SafeHtml[], cls = '') => html`<div class="pgrid ${cls}">${cards}</div>`;
const sectionHead = (title: string, link?: [string, string]) => html`<div class="section-head"><h2>${title}</h2>${link ? html`<a href="${link[0]}">${link[1]} &rsaquo;</a>` : ''}</div>`;

/* ------------------------------------------------------------------ HOME */
app.get('/', async (c) => {
  const db = c.env.DB, user = c.get('user');
  const [cats, hot, rec, cust, sup] = await Promise.all([
    loadCategories(db),
    fetchCards(db, '', [], 'p.sold_count DESC, p.id DESC', 10),
    fetchCards(db, '', [], 'p.rating DESC, p.rating_count DESC, p.id DESC', 15),
    fetchCards(db, 'p.customizable=1', [], 'p.sold_count DESC', 4),
    db.prepare(`${SUPPLIER_SELECT} ORDER BY v.verified DESC, v.rating DESC, v.rating_count DESC LIMIT 4`).all<SupplierCardData>(),
  ]);
  const suppliers = await withThumbs(db, sup.results);
  let hero: { key?: string; headline?: string; sub?: string } = {};
  try { hero = JSON.parse((await c.env.KV.get('site:hero')) ?? '{}'); } catch { /* default */ }
  const heroBg = hero.key ? ` style="background-image:linear-gradient(135deg,rgba(1,45,36,.80),rgba(3,60,47,.45)),url('/media/${hero.key}');background-size:cover;background-position:center"` : '';
  const body = html`
<div class="container">
  ${hero.key ? html`<a class="top-banner" href="/search" aria-label="Browse all products"><img src="/media/${hero.key}" alt="" fetchpriority="high"></a>` : ''}
  <section class="hero" aria-label="Featured">
    <div class="hero-banner"${raw(heroBg)}>
      <span class="hero-eyebrow">Verified sourcing, worldwide</span>
      ${hero.headline ? html`<h1>${hero.headline}</h1>` : html`<h1>Source the <em>finest</em> from verified manufacturers</h1>`}
      <p>${hero.sub || 'Millions of ready-to-ship and made-to-order products. Compare tiered prices, chat with suppliers and pay securely with Trade Assurance.'}</p>
      <form class="hero-search" action="/search" method="get"><input type="search" name="q" placeholder="Search products, e.g. leather handbag" aria-label="Search products" enterkeyhint="search"><button type="submit">Search</button></form>
      <div class="row"><a class="btn btn-primary btn-lg" href="/rfq/new">Request for quotation</a><a class="btn btn-outline btn-lg" href="/verified">Verified manufacturers</a></div>
      <div class="hero-pills"><span>${icon('shield')} Escrow protected</span><span>${icon('badge-check')} Audited suppliers</span><span>${icon('truck')} Tracked delivery</span></div>
    </div>
    <aside class="hero-side">
      <div class="card">
        ${user ? html`<div class="welcome"><span class="avatar">${(user.full_name || user.username).charAt(0).toUpperCase()}</span><div><b>Hi, ${user.full_name || user.username}</b><div class="small muted">Welcome back</div></div></div>
          <div class="row"><a class="btn btn-sm" href="/orders">Orders</a><a class="btn btn-sm" href="/messages">Messages</a><a class="btn btn-sm" href="/wishlist">Wishlist</a></div>`
        : html`<div class="welcome"><span class="avatar">B</span><div><b>Welcome to B Luxury</b><div class="small muted">Join to get quotes &amp; track orders</div></div></div>
          <div class="row"><a class="btn btn-primary btn-sm" href="/signup">Create account</a><a class="btn btn-outline btn-sm" href="/login">Sign in</a></div>`}
      </div>
      <div class="card"><div class="panel-title">${icon('rfq')} One request, many quotes</div><p class="small muted">Tell suppliers what you need and compare offers within 24 hours.</p><a class="btn btn-outline btn-sm" href="/rfq/new">Post a request</a></div>
      <div class="card"><div class="panel-title">${icon('shield')} Trade Assurance</div><p class="small muted">Your payment is held in escrow until the goods arrive as agreed.</p><a class="btn btn-sm" href="/verified">Learn more</a></div>
    </aside>
  </section>

  <section class="trust-strip" aria-label="Why B Luxury">
    <div>${icon('shield')}<p style="margin:0"><b>Secure payments</b><span>Escrow until delivery</span></p></div>
    <div>${icon('badge-check')}<p style="margin:0"><b>Verified suppliers</b><span>Licence and factory audited</span></p></div>
    <div>${icon('truck')}<p style="margin:0"><b>Tracked shipping</b><span>Factory to your door</span></p></div>
    <div>${icon('help')}<p style="margin:0"><b>Dispute support</b><span>We step in if needed</span></p></div>
  </section>

  <section class="section">${sectionHead('Shop by category', ['/categories', 'All categories'])}
    <div class="cat-icons">${cats.slice(0, 20).map((ct) => html`<a class="cat-ic" href="/c/${ct.slug}"><span class="ci">${categoryIcon(ct.slug)}</span><span>${ct.name}</span></a>`)}</div>
  </section>

  <section class="section">${sectionHead('Hot-sellers', ['/search?sort=orders', 'View more'])}
    ${hot.length ? grid(hot.map((p) => productCard(p, { compare: true }))) : emptyState('No products yet', 'Check back soon, new suppliers are joining every day.', { href: '/signup?as=seller', label: 'Become a supplier' })}
  </section>

  <section class="app-banner" aria-label="Get the app">
    <div><h2>Take B Luxury with you</h2><p>Install the app for faster browsing, instant order alerts and chat with suppliers. No app store needed, it installs straight from your browser.</p>
      <div class="btns"><a class="btn btn-primary btn-lg" href="/apps" data-install>${icon('install')} Get the app</a><a class="btn btn-outline btn-lg" href="/apps">Seller &amp; Admin apps</a></div></div>
    <div class="app-phone" aria-hidden="true"><img src="/img/logo-bluxury.png" alt="" width="64" height="64"><b>B Luxury</b><small>Wholesale</small></div>
  </section>

  <section class="section">${sectionHead('Recommended for you', ['/search', 'See all'])}
    ${rec.length ? grid(rec.map((p) => productCard(p, { compare: true }))) : ''}
  </section>

  <section class="rfq-banner"><div><h2>Can't find what you need?</h2><p>Post one Request for Quotation and let verified suppliers compete for your order. Free, takes 2 minutes.</p><a class="btn btn-primary btn-lg" href="/rfq/new">Request for quotation</a></div>
    <div class="rfq-steps"><div><i>1</i> Describe your product &amp; quantity</div><div><i>2</i> Receive quotes from suppliers</div><div><i>3</i> Compare, chat and order securely</div></div></section>

  ${cust.length ? html`<section class="section">${sectionHead('Fast customization', ['/search?custom=1', 'More customizable products'])}<div class="cust-row">${cust.map((p) => productCard(p))}</div></section>` : ''}

  <section class="section">${sectionHead('Top-ranking suppliers', ['/suppliers', 'All suppliers'])}
    <div class="ranking">${suppliers.map((s) => supplierCard(s))}</div>
  </section>
</div>`;
  return render(c, { title: 'B Luxury - Global wholesale marketplace', body });
});

/* ------------------------------------------------------------ CATEGORIES */
app.get('/categories', async (c) => {
  const cats = await loadCategories(c.env.DB);
  const body = html`<div class="container">${breadcrumb([{ label: 'Home', href: '/' }, { label: 'All categories' }])}<h1>All categories</h1><p class="muted">Browse every product family, from electronics to fine jewelry.</p>
  ${cats.length ? html`<div class="grid cols-3">${cats.map((ct) => html`<div class="card card-pad card-hover"><h3 class="row nowrap"><span class="ci-s">${categoryIcon(ct.slug)}</span><a href="/c/${ct.slug}">${ct.name}</a></h3>
    <div class="chips">${(ct.children || []).map((s) => html`<a class="chip" href="/c/${s.slug}">${s.name}</a>`)}</div></div>`)}</div>` : emptyState('No categories yet')}</div>`;
  return render(c, { title: 'All categories', body });
});

/* ---------------------------------------------------- LISTING (shared) */
interface F { q: string; ta: boolean; instant: boolean; verified: boolean; custom: boolean; rating: number; moq: number; min: number; max: number; years: number; country: string; sort: string; page: number }
function parseF(q: Record<string, string>): F {
  return {
    q: (q.q || '').trim().slice(0, 100), ta: q.ta === '1', instant: q.instant === '1', verified: q.verified === '1', custom: q.custom === '1',
    rating: q.rating ? parseFloat(q.rating) || 0 : 0, moq: int(q.moq, 0), min: Math.round((parseFloat(q.min || '') || 0) * 100), max: Math.round((parseFloat(q.max || '') || 0) * 100),
    years: int(q.years, 0), country: (q.country || '').slice(0, 60), sort: q.sort || 'best', page: int(q.page, 1, 1, 500),
  };
}
function productWhere(f: F, catIds?: number[], m?: TextMatch) {
  const w: string[] = [], p: unknown[] = [];
  if (m) { w.push(m.where); p.push(...m.params); }
  if (catIds?.length) { w.push(`p.category_id IN (${catIds.map(() => '?').join(',')})`); p.push(...catIds); }
  if (f.ta) w.push('v.trade_assurance=1');
  if (f.instant) w.push('p.instant_order=1');
  if (f.verified) w.push('v.verified=1');
  if (f.custom) w.push('p.customizable=1');
  if (f.rating) { w.push('p.rating>=?'); p.push(f.rating); }
  if (f.moq) { w.push('p.moq<=?'); p.push(f.moq); }
  if (f.min) { w.push('p.base_price>=?'); p.push(f.min); }
  if (f.max) { w.push('p.base_price<=?'); p.push(f.max); }
  if (f.years) { w.push('v.year_established<=?'); p.push(new Date().getFullYear() - f.years); }
  if (f.country) { w.push('v.country=?'); p.push(f.country); }
  return { where: w.join(' AND '), params: p };
}
function productOrder(f: F, m?: TextMatch): { sql: string; params: unknown[] } {
  switch (f.sort) {
    case 'new': return { sql: 'p.created_at DESC, p.id DESC', params: [] };
    case 'price_asc': return { sql: 'p.base_price ASC', params: [] };
    case 'price_desc': return { sql: 'p.base_price DESC', params: [] };
    case 'orders': return { sql: 'p.sold_count DESC', params: [] };
    default: return m
      ? { sql: `${m.score} DESC, v.verified DESC, p.sold_count DESC, p.id DESC`, params: m.scoreParams }
      :{ sql: 'v.verified DESC, p.sold_count DESC, p.id DESC', params: [] };
  }
}
const PAGE = 20;

async function countries(db: D1Database): Promise<string[]> {
  const r = await db.prepare(`SELECT DISTINCT country FROM vendors WHERE status='active' AND approval_status='approved' AND country IS NOT NULL AND country<>'' ORDER BY country`).all<{ country: string }>();
  return r.results.map((x) => x.country);
}

function filterPanel(base: string, raw0: Record<string, string>, f: F, ctry: string[], hidden: Record<string, string | undefined>, mode: 'products' | 'suppliers') {
  const cb = (name: string, label: string, on: boolean, val = '1') => html`<label class="checkbox"><input type="checkbox" name="${name}" value="${val}" ${on ? raw('checked') : ''}> ${label}</label>`;
  return html`<form class="filters" method="get" action="${base}" data-filters>
    <div class="f-head"><span>Filters</span><button type="button" class="icon-btn filter-toggle" data-filter-close aria-label="Close filters">${icon('close')}</button></div>
    ${Object.entries(hidden).filter(([, v]) => v).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
    <h4>Supplier</h4>
    ${cb('ta', 'Trade Assurance', f.ta)}${cb('verified', 'Verified supplier', f.verified)}
    ${mode === 'products' ? html`${cb('instant', 'Instant order', f.instant)}${cb('custom', 'Customizable', f.custom)}` : ''}
    <h4>Rating</h4>${cb('rating', '4.5 &amp; up'.replace('&amp;', '&'), f.rating >= 4.5, '4.5')}
    <h4>Years in business</h4>
    <select class="input" name="years" aria-label="Years in business">${[0, 3, 5, 10].map((y) => html`<option value="${y || ''}" ${f.years === y ? raw('selected') : ''}>${y ? y + '+ years' : 'Any'}</option>`)}</select>
    <h4>Supplier country</h4>
    <select class="input" name="country" aria-label="Country"><option value="">Any</option>${ctry.map((x) => html`<option ${f.country === x ? raw('selected') : ''}>${x}</option>`)}</select>
    ${mode === 'products' ? html`<h4>Price (USD)</h4><div class="range"><input class="input" type="number" min="0" step="any" name="min" placeholder="Min" value="${f.min ? f.min / 100 : ''}"><span>-</span><input class="input" type="number" min="0" step="any" name="max" placeholder="Max" value="${f.max ? f.max / 100 : ''}"></div>
    <h4>Min. order quantity</h4><select class="input" name="moq" aria-label="MOQ"><option value="">Any</option>${[1, 5, 10, 50, 100, 500].map((m) => html`<option value="${m}" ${f.moq === m ? raw('selected') : ''}>≤ ${m}</option>`)}</select>` : ''}
    <div class="form-actions"><button class="btn btn-primary" type="submit">Show results</button><a class="btn" href="${href(base, hidden)}">Clear</a></div>
  </form>`;
}

function chipsRow(base: string, params: Record<string, string | undefined>, f: F) {
  const toggle = (key: string, label: string, on: boolean, val = '1') =>
    html`<a class="chip ${on ? 'active' : ''}" href="${href(base, params, { [key]: on ? null : val })}">${label}${on ? html` <span class="chip-x">&times;</span>` : ''}</a>`;
  return html`<div class="chips">${toggle('ta', 'Trade Assurance', f.ta)}${toggle('instant', 'Instant order', f.instant)}${toggle('moq', 'MOQ ≤ 5', f.moq === 5, '5')}${toggle('verified', 'Verified supplier', f.verified)}${toggle('rating', '4.5+ rating', f.rating >= 4.5, '4.5')}${toggle('custom', 'Customizable', f.custom)}${toggle('years', '5+ yrs', f.years === 5, '5')}</div>`;
}

async function productListing(c: C, opts: { base: string; hidden: Record<string, string | undefined>; catIds?: number[]; head?: SafeHtml; crumbs: SafeHtml; layoutTitle: string; desc?: string }) {
  const db = c.env.DB, q = c.req.query();
  const f = parseF(q);
  const countWith = async (m?: TextMatch) => {
    const { where, params } = productWhere(f, opts.catIds, m);
    return (await db.prepare(`SELECT COUNT(*) AS n ${PRODUCT_CARD_FROM} WHERE ${PRODUCT_VISIBLE} ${where ? 'AND ' + where : ''}`).bind(...params).first<{ n: number }>())?.n || 0;
  };
  const words = queryWords(f.q);
  const best = words.length ? await bestMatch(db, words, countWith) : { match: undefined, total: await countWith() };
  const match = best.match, similar = !!match && match.level > 0 && best.total > 0;
  const { where, params } = productWhere(f, opts.catIds, match);
  const ord = productOrder(f, match);
  const total = best.total, pages = Math.max(1, Math.ceil(total / PAGE)), page = Math.min(f.page, pages);
  const [rows, ctry] = await Promise.all([fetchCards(db, where, params, ord.sql, PAGE, (page - 1) * PAGE, ord.params), countries(db)]);
  const keep: Record<string, string | undefined> = { ...opts.hidden, q: f.q || undefined, ta: f.ta ? '1' : undefined, instant: f.instant ? '1' : undefined, verified: f.verified ? '1' : undefined, custom: f.custom ? '1' : undefined,
    rating: f.rating ? String(f.rating) : undefined, moq: f.moq ? String(f.moq) : undefined, min: q.min, max: q.max, years: f.years ? String(f.years) : undefined, country: f.country || undefined, sort: f.sort !== 'best' ? f.sort : undefined };
  const sorts: [string, string][] = [['best', 'Best match'], ['new', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['orders', 'Orders']];
  const filterHidden = { ...opts.hidden, q: f.q || undefined, sort: f.sort !== 'best' ? f.sort : undefined };
  const active = [f.ta && 'Trade Assurance', f.instant && 'Instant order', f.verified && 'Verified', f.custom && 'Customizable', f.rating && `${f.rating}+ rating`, f.moq && `MOQ ≤ ${f.moq}`, f.min && `Min ${usd(f.min)}`, f.max && `Max ${usd(f.max)}`, f.years && `${f.years}+ yrs`, f.country].filter(Boolean);
  const body = html`<div class="container">${opts.crumbs}${opts.head || ''}
  <div class="listing">
    ${filterPanel(opts.base, q, f, ctry, filterHidden, 'products')}
    <section style="min-width:0">
      <div class="sortbar">${chipsRow(opts.base, keep, f)}
      <div class="result-head"><div><b>${total.toLocaleString('en-US')}</b> product${total === 1 ? '' : 's'}${f.q ? (similar ? html` similar to <b>&ldquo;${f.q}&rdquo;</b>` : html` for <b>&ldquo;${f.q}&rdquo;</b>`) : ''}${active.length ? html` <a class="small" href="${href(opts.base, opts.hidden)}">Clear all filters</a>` : ''}</div>
        <div class="row"><button class="btn btn-sm filter-toggle" type="button" data-filter-toggle>${icon('filter')} Filters</button>
        <form method="get" action="${opts.base}">${Object.entries(keep).filter(([k, v]) => v && k !== 'sort').map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<label class="small muted">Sort by <select class="input" style="width:auto;display:inline-block;min-height:34px;padding:4px 8px" name="sort" data-autosort onchange="this.form.submit()">${sorts.map(([v, l]) => html`<option value="${v}" ${f.sort === v ? raw('selected') : ''}>${l}</option>`)}</select></label></form></div></div></div>
      ${rows.length ? grid(rows.map((p) => productCard(p, { compare: true })), 'pg4') : emptyState('No products match', f.q ? 'Try different keywords or remove some filters, or post a request for quotation.' : 'Try removing some filters.', { href: '/rfq/new', label: 'Request for quotation' }, 'search')}
      ${pagination({ page, pages, baseUrl: href(opts.base, keep) })}
    </section>
  </div></div>`;
  return render(c, { title: opts.layoutTitle, body, q: f.q, description: opts.desc });
}

async function supplierListing(c: C, base: string, hidden: Record<string, string | undefined>, titleStr: string) {
  const db = c.env.DB, q = c.req.query(), f = parseF(q);
  const w: string[] = [], p: unknown[] = [];
  for (const t of queryWords(f.q)) { w.push(`(v.company_name LIKE ? ESCAPE '\\' OR v.main_categories LIKE ? ESCAPE '\\' OR v.tagline LIKE ? ESCAPE '\\' OR v.description LIKE ? ESCAPE '\\')`); const l = like(t); p.push(l, l, l, l); }
  if (f.ta) w.push('v.trade_assurance=1'); if (f.verified) w.push('v.verified=1');
  if (f.rating) { w.push('v.rating>=?'); p.push(f.rating); }
  if (f.years) { w.push('v.year_established<=?'); p.push(new Date().getFullYear() - f.years); }
  if (f.country) { w.push('v.country=?'); p.push(f.country); }
  const cond = w.length ? ' AND ' + w.join(' AND ') : '';
  const cnt = await db.prepare(`SELECT COUNT(*) AS n FROM vendors v WHERE v.status='active' AND v.approval_status='approved'${cond}`).bind(...p).first<{ n: number }>();
  const total = cnt?.n || 0, per = 12, pages = Math.max(1, Math.ceil(total / per)), page = Math.min(f.page, pages);
  const order = f.sort === 'new' ? 'v.created_at DESC' : f.sort === 'years' ? 'v.year_established ASC' : 'v.verified DESC, v.rating DESC, v.rating_count DESC';
  const [rs, ctry] = await Promise.all([db.prepare(`${SUPPLIER_SELECT}${cond} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...p, per, (page - 1) * per).all<SupplierCardData>(), countries(db)]);
  const rows = await withThumbs(db, rs.results);
  const keep: Record<string, string | undefined> = { ...hidden, q: f.q || undefined, ta: f.ta ? '1' : undefined, verified: f.verified ? '1' : undefined, rating: f.rating ? String(f.rating) : undefined, years: f.years ? String(f.years) : undefined, country: f.country || undefined, sort: f.sort !== 'best' ? f.sort : undefined };
  const body = html`<div class="container">${breadcrumb([{ label: 'Home', href: '/' }, { label: 'Suppliers' }])}
  <div class="listing">${filterPanel(base, q, f, ctry, { ...hidden, q: f.q || undefined }, 'suppliers')}
  <section>
    <div class="result-head"><div><h1 style="font-size:20px;margin:0">${titleStr}</h1><span class="muted">${total.toLocaleString('en-US')} supplier${total === 1 ? '' : 's'}${f.q ? html` matching <b>&ldquo;${f.q}&rdquo;</b>` : ''}</span></div>
      <button class="btn btn-sm filter-toggle" type="button" data-filter-toggle>${icon('filter')} Filters</button></div>
    ${rows.length ? html`<div class="grid cols-3">${rows.map((s) => supplierCard(s))}</div>` : emptyState('No suppliers found', 'Try a different search or remove filters.', { href: '/suppliers', label: 'Browse all suppliers' }, 'factory')}
    ${pagination({ page, pages, baseUrl: href(base, keep) })}
  </section></div></div>`;
  return render(c, { title: titleStr, body, q: f.q, tab: 'suppliers' });
}

app.get('/search', async (c) => {
  const q = c.req.query();
  if (q.tab === 'suppliers') return supplierListing(c, '/search', { tab: 'suppliers' }, 'Suppliers');
  const catSlug = q.cat || '';
  let catIds: number[] | undefined, catRow: Cat | undefined;
  if (catSlug) {
    const r = await c.env.DB.prepare('SELECT id, slug, name, parent_id FROM categories WHERE slug=?').bind(catSlug).first<Cat>();
    if (r) { catRow = r; const ch = await c.env.DB.prepare('SELECT id FROM categories WHERE parent_id=?').bind(r.id).all<{ id: number }>(); catIds = [r.id, ...ch.results.map((x) => x.id)]; }
  }
  const f = parseF(q);
  return productListing(c, {
    base: '/search', hidden: { cat: catRow?.slug }, catIds,
    crumbs: breadcrumb([{ label: 'Home', href: '/' }, { label: f.q ? `Search: ${f.q}` : 'All products' }]),
    layoutTitle: f.q ? `${f.q} - Search` : 'Search products',
  });
});

app.get('/c/:slug', async (c) => {
  const db = c.env.DB, slug = c.req.param('slug');
  const cat = await db.prepare('SELECT id, slug, name, parent_id, icon FROM categories WHERE slug=?').bind(slug).first<Cat>();
  if (!cat) return render(c, { title: 'Category not found', body: html`<div class="container">${emptyState('Category not found', '', { href: '/categories', label: 'All categories' })}</div>` }, 404);
  const [kids, parent] = await Promise.all([
    db.prepare('SELECT id, slug, name FROM categories WHERE parent_id=? ORDER BY sort, name').bind(cat.id).all<Cat>(),
    cat.parent_id ? db.prepare('SELECT id, slug, name FROM categories WHERE id=?').bind(cat.parent_id).first<Cat>() : Promise.resolve(null),
  ]);
  const ids = [cat.id, ...kids.results.map((k) => k.id)];
  const crumbs = breadcrumb([{ label: 'Home', href: '/' }, { label: 'Categories', href: '/categories' }, ...(parent ? [{ label: parent.name, href: `/c/${parent.slug}` }] : []), { label: cat.name }]);
  const head = html`<div class="page-title"><span class="ci">${categoryIcon(cat.slug)}</span><h1>${cat.name}</h1></div>${kids.results.length ? html`<div class="subcats">${kids.results.map((k) => html`<a class="chip" href="/c/${k.slug}">${k.name}</a>`)}</div>` : ''}`;
  return productListing(c, { base: `/c/${slug}`, hidden: {}, catIds: ids, crumbs, head, layoutTitle: cat.name, desc: `Buy ${cat.name} from verified suppliers on B Luxury.` });
});

app.get('/suppliers', (c) => supplierListing(c, '/suppliers', {}, 'Suppliers'));

/* --------------------------------------------------------------- PRODUCT */
/** Product detail. With `store`, it renders inside that vendor's own storefront chrome (own logo, cart, installable app). */
export async function productPage(c: C, idParam: string | undefined, store?: { slug: string }) {
  const db = c.env.DB, id = int(idParam, 0);
  const sb = store ? '/' + store.slug : '';
  const p = id ? await db.prepare(`SELECT p.*, v.slug AS vendor_slug, v.company_name, v.logo_key, v.country AS vcountry, v.city AS vcity, v.year_established, v.verified AS vverified, v.trade_assurance AS vta,
      v.response_hours, v.on_time_rate, v.rating AS vrating, v.rating_count AS vrating_count, v.revenue_range, v.employees, v.business_type, v.certifications, v.main_categories, v.user_id AS vuser, v.theme_color AS vtheme
    FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.id=? AND ${PRODUCT_VISIBLE}`).bind(id).first<any>() : null;
  if (p && store && p.vendor_slug !== store.slug) return c.notFound();
  if (!p) return render(c, { title: 'Product not found', body: html`<div class="container">${emptyState('This product is unavailable', 'It may have been removed or is no longer for sale.', { href: '/search', label: 'Browse products' })}</div>` }, 404);

  const [imgs, tiers, vars, revs, similar, cat] = await Promise.all([
    db.prepare('SELECT r2_key FROM product_images WHERE product_id=? ORDER BY sort, id').bind(id).all<{ r2_key: string }>(),
    db.prepare('SELECT min_qty, max_qty, price FROM price_tiers WHERE product_id=? ORDER BY min_qty').bind(id).all<Tier>(),
    db.prepare('SELECT name, options FROM product_variants WHERE product_id=? ORDER BY id').bind(id).all<{ name: string; options: string }>(),
    db.prepare(`SELECT r.rating, r.body, r.created_at, u.username, u.full_name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=? ORDER BY r.created_at DESC LIMIT 30`).bind(id).all<any>(),
    store ? fetchCards(db, 'p.vendor_id=? AND p.id<>?', [p.vendor_id, id], 'p.sold_count DESC', 10)
      : p.category_id ? fetchCards(db, 'p.category_id=? AND p.id<>?', [p.category_id, id], 'p.sold_count DESC', 10) : fetchCards(db, 'p.id<>?', [id], 'p.sold_count DESC', 10),
    p.category_id ? db.prepare('SELECT c.name, c.slug, c.parent_id, pc.name AS pname, pc.slug AS pslug FROM categories c LEFT JOIN categories pc ON pc.id=c.parent_id WHERE c.id=?').bind(p.category_id).first<any>() : Promise.resolve(null),
  ]);
  try { c.executionCtx.waitUntil(db.prepare('INSERT INTO page_views (vendor_id, product_id) VALUES (?,?)').bind(p.vendor_id, id).run().then(() => undefined, () => undefined)); } catch { /* no execution context */ }

  const images = imgs.results.map((i) => imgUrl(i.r2_key));
  if (!images.length) images.push(imgUrl(null));
  const ts = tiers.results;
  const unit = p.unit || 'piece';
  const specs = safeJson<Record<string, unknown>>(p.specs, {});
  const certs = safeJson<string[]>(p.certifications, []);
  const stars = revs.results.length ? revs.results.reduce((a: number, r: any) => a + r.rating, 0) / revs.results.length : p.rating || 0;
  const years = yearsOf(p.year_established);
  const user = c.get('user');
  const d0 = new Date(Date.now() + ((p.lead_time_days || 7) + 7) * 864e5), d1 = new Date(Date.now() + ((p.lead_time_days || 7) + 15) * 864e5);
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const minPrice = ts.length ? ts[ts.length - 1].price : p.base_price;
  const firstPrice = ts.length ? ts[0].price : p.base_price;
  const here = store ? `${sb}/product/${p.id}` : `/p/${p.id}/${p.slug || slugText(p.title)}`;
  const crumbs = store
    ? breadcrumb([{ label: p.company_name, href: sb }, { label: 'Products', href: sb + '/products' }, { label: p.title }])
    : breadcrumb([{ label: 'Home', href: '/' }, ...(cat?.pname ? [{ label: cat.pname, href: `/c/${cat.pslug}` }] : []), ...(cat ? [{ label: cat.name, href: `/c/${cat.slug}` }] : []), { label: p.title }]);
  const csrf = c.get('csrf');
  const csrfField = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const back = store ? html`<input type="hidden" name="redirect" value="${sb}/cart">` : '';

  const body = html`<div class="container">${crumbs}
  <div class="pd">
    <div class="gal"><div class="gal-main" data-gal-main><img src="${images[0]}" alt="${p.title}"></div>
      ${images.length > 1 ? html`<div class="gal-thumbs">${images.map((u, i) => html`<button type="button" data-gal-thumb="${u}" class="${i === 0 ? 'on' : ''}" aria-label="Image ${i + 1}"><img src="${u}" alt="" loading="lazy"></button>`)}</div>` : ''}</div>

    <div>
      <h1>${p.title}</h1>
      <div class="pd-meta">${ratingStars(stars, revs.results.length || p.rating_count)}<span>${(p.sold_count || 0).toLocaleString('en-US')} sold</span>${p.customizable ? html`<span class="badge badge-brand">Customizable</span>` : ''}${p.instant_order ? html`<span class="badge badge-brand">Instant order</span>` : ''}</div>
      <div class="card card-pad">
        ${priceTierTable(ts, unit, { price: p.base_price, moq: p.moq })}
        ${p.old_price && p.old_price > firstPrice ? html`<div class="small muted" style="margin-top:8px">List price <span class="price-old" style="margin:0">${usd(p.old_price)}</span></div>` : ''}
        <div class="small muted" style="margin-top:8px">Min. order: <b>${p.moq} ${unit}${p.moq > 1 ? 's' : ''}</b> &middot; Stock: ${p.stock > 0 ? p.stock.toLocaleString('en-US') : 'On request'} &middot; Lead time: ${p.lead_time_days || 7} days</div>
        ${p.sample_price ? html`<div class="row" style="margin-top:10px"><span class="badge badge-ok">Sample</span><b>${usd(p.sample_price)}</b><span class="small muted">per sample, 1 unit</span></div>` : ''}
      </div>

      ${vars.results.map((v, vi) => html`<div class="opt-group"><span class="label">${v.name}</span>${safeJson<string[]>(v.options, []).map((o, oi) => html`<label class="opt"><input type="radio" name="vopt_${vi}" data-variant="${v.name}" value="${o}" ${oi === 0 ? raw('checked') : ''}>${o}</label>`)}</div>`)}

      <div class="opt-group"><span class="label">Quantity</span>
        <div class="row"><div class="qty"><button type="button" data-qty-step="-1" aria-label="Decrease">&minus;</button><input type="number" data-qty data-moq="${p.moq}" min="${p.moq}" value="${p.moq}" aria-label="Quantity" inputmode="numeric"><button type="button" data-qty-step="1" aria-label="Increase">+</button></div><span class="small muted">${unit}s</span></div>
        <div class="error-text" data-moq-warn hidden>Minimum order is ${p.moq} ${unit}${p.moq > 1 ? 's' : ''}.</div></div>
      <div class="buy-total"><span>Unit price <b data-unit-price>${usd(firstPrice)}</b></span><span>Total <b data-total>${usd(firstPrice * p.moq)}</b></span></div>

      <div class="ship-box"><div>${icon('truck')} <b>Shipping:</b> calculated at checkout. Est. delivery <b>${fmt(d0)} - ${fmt(d1)}</b></div><div class="muted">Ships from ${[p.vcity, p.vcountry].filter(Boolean).join(', ') || 'supplier'}</div></div>

      <div class="pd-actions">
        <form class="fx" method="post" action="/cart/add" data-variants-form>${csrfField}${back}<input type="hidden" name="product_id" value="${p.id}"><input type="hidden" name="qty" value="${p.moq}" data-qty-mirror><input type="hidden" name="variants" value="{}"><button class="btn btn-primary btn-lg btn-block" type="submit">Add to cart</button></form>
        <a class="btn btn-outline btn-lg" style="flex:1;min-width:120px" href="/messages/start?vendor=${p.vendor_id}&amp;product=${p.id}">${icon('msg')} Chat now</a>
        <form method="post" action="/wishlist/toggle">${csrfField}<input type="hidden" name="product_id" value="${p.id}"><input type="hidden" name="redirect" value="${here}"><button class="btn btn-lg" type="submit" aria-label="Add to wishlist">${icon('heart')}</button></form>
        <button class="btn btn-lg" type="button" data-cmp-add="${p.id}" data-title="${p.title}" aria-label="Compare">${icon('scale')}</button>
      </div>
      <details class="card card-pad" style="margin-top:14px"><summary class="bold" style="cursor:pointer">Send inquiry to supplier</summary>
        <form method="post" action="/messages/start" style="margin-top:12px">${csrfField}<input type="hidden" name="vendor_id" value="${p.vendor_id}"><input type="hidden" name="product_id" value="${p.id}">
          <div class="form-row"><label for="inq">Your message</label><textarea class="input" id="inq" name="message" required minlength="5" placeholder="Tell the supplier what you need: quantity, customisation, destination...">Hi, I'm interested in "${p.title}". Please send your best price for ${p.moq} ${unit}s.</textarea></div>
          <input type="hidden" name="quantity" value="${p.moq}"><button class="btn btn-primary" type="submit">Send inquiry</button></form></details>
    </div>

    <aside class="side-col">
      <div class="ta-box"><b>${icon('shield')} Trade Assurance</b><ul>${TA_POINTS.map((t) => html`<li>${t}</li>`)}</ul></div>
      <div class="card card-pad"><div class="row nowrap"><a class="scard-logo" href="/${p.vendor_slug}">${p.logo_key ? html`<img src="${imgUrl(p.logo_key)}" alt="">` : String(p.company_name).charAt(0)}</a>
        <div class="grow"><a class="scard-title" href="/${p.vendor_slug}">${p.company_name}</a><div class="scard-facts">${p.vverified ? html`<span class="verified">${icon('check')} Verified</span>` : ''}${p.business_type ? html`<span>${p.business_type}</span>` : ''}</div></div></div>
        <div class="scard-facts" style="margin:10px 0">${years ? html`<span>${years} yrs</span>` : ''}<span>${[p.vcity, p.vcountry].filter(Boolean).join(', ')}</span>${ratingStars(p.vrating, p.vrating_count)}</div>
        <div class="small muted">Response ≤ ${Math.round(p.response_hours || 24)}h &middot; On-time ${Math.round(p.on_time_rate || 0)}%</div>
        <div class="row" style="margin-top:10px"><a class="btn btn-outline btn-sm" href="/${p.vendor_slug}">Visit store</a><a class="btn btn-sm" href="/${p.vendor_slug}/contact">Contact</a></div></div>
    </aside>
  </div>

  <section class="card card-pad" style="margin-top:22px"><div class="tabs" data-tabs role="tablist"><button class="tab active" data-tab="desc">Description</button><button class="tab" data-tab="specs">Specifications</button><button class="tab" data-tab="reviews">Reviews (${revs.results.length})</button><button class="tab" data-tab="supplier">Supplier</button></div>
    <div class="tab-panel active" id="tab-desc"><div class="desc">${p.description || 'No description provided.'}</div></div>
    <div class="tab-panel" id="tab-specs">${Object.keys(specs).length ? html`<div class="kv"><div>MOQ</div><div>${p.moq} ${unit}</div>${Object.entries(specs).map(([k, v]) => html`<div>${k}</div><div>${typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>`)}</div>` : html`<p class="muted">No specifications listed.</p>`}</div>
    <div class="tab-panel" id="tab-reviews">${revs.results.length ? html`<div class="row" style="margin-bottom:8px"><b style="font-size:28px">${stars.toFixed(1)}</b>${ratingStars(stars)}<span class="muted">${revs.results.length} review${revs.results.length === 1 ? '' : 's'}</span></div>${revs.results.map((r: any) => html`<div class="review"><div class="row">${ratingStars(r.rating)}<b>${maskName(r.full_name || r.username)}</b><span class="small muted">${String(r.created_at).slice(0, 10)}</span></div><p>${r.body || ''}</p></div>`)}` : html`<p class="muted">No reviews yet. Buyers can review after their order is delivered.</p>`}</div>
    <div class="tab-panel" id="tab-supplier"><div class="kv"><div>Company</div><div><a href="/${p.vendor_slug}">${p.company_name}</a></div><div>Business type</div><div>${p.business_type || '-'}</div><div>Location</div><div>${[p.vcity, p.vcountry].filter(Boolean).join(', ') || '-'}</div><div>Year established</div><div>${p.year_established || '-'}</div><div>Employees</div><div>${p.employees || '-'}</div><div>Annual revenue</div><div>${p.revenue_range || '-'}</div><div>Main products</div><div>${p.main_categories || '-'}</div><div>Certifications</div><div>${certs.length ? certs.join(', ') : '-'}</div></div></div>
  </section>

  ${similar.length ? html`<section class="section">${sectionHead(store ? 'More from this store' : 'Similar products')}${grid(similar.map((s) => productCard(s, { compare: true, store: store?.slug })))}</section>` : ''}
  </div>
  <div class="sticky-buy" role="region" aria-label="Quick buy">
    <div class="sb-price"><small>From</small><b data-unit-price>${usd(firstPrice)}</b></div>
    <form method="post" action="/cart/add" data-variants-form>${csrfField}${back}<input type="hidden" name="product_id" value="${p.id}"><input type="hidden" name="qty" value="${p.moq}" data-qty-mirror><input type="hidden" name="variants" value="{}"><button class="btn btn-primary" type="submit">${icon('cart')} Add to cart</button></form>
    <a class="btn btn-outline" href="/messages/start?vendor=${p.vendor_id}&amp;product=${p.id}" aria-label="Chat now">${icon('msg')}</a>
  </div>`;
  void user; void minPrice;
  return render(c, {
    title: p.title, body, description: String(p.description || p.title).slice(0, 160), bodyClass: 'has-sticky-buy',
    ...(store ? { chrome: 'store' as const, themeColor: customAccent({ theme_color: p.vtheme } as any) ?? undefined, store: { slug: store.slug, name: p.company_name, logo: p.logo_key ? imgUrl(p.logo_key) : null }, head: raw('<link rel="stylesheet" href="/css/store.css">'), scripts: ['/js/seller.js'], canonical: undefined } : {}),
  });
}
app.get('/p/:id/:slug?', (c) => productPage(c, c.req.param('id')));

function maskName(n: string) { return n.length <= 2 ? n + '***' : n.slice(0, 1) + '***' + n.slice(-1); }

/* --------------------------------------------------------------- COMPARE */
app.get('/compare', async (c) => {
  const db = c.env.DB;
  const ids = [...new Set((c.req.query('ids') || '').split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0))].slice(0, 4);
  let rows: (ProductCardData & { specs?: string | null; lead_time_days?: number | null })[] = [];
  const tiers = new Map<number, Tier[]>();
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const r = await db.prepare(`SELECT ${PRODUCT_CARD_SELECT}, p.specs ${PRODUCT_CARD_FROM} WHERE ${PRODUCT_VISIBLE} AND p.id IN (${ph})`).bind(...ids).all<any>();
    rows = ids.map((i) => r.results.find((x: any) => x.id === i)).filter(Boolean) as any;
    const t = await db.prepare(`SELECT product_id, min_qty, max_qty, price FROM price_tiers WHERE product_id IN (${ph}) ORDER BY min_qty`).bind(...ids).all<Tier & { product_id: number }>();
    for (const x of t.results) tiers.set(x.product_id, [...(tiers.get(x.product_id) || []), x]);
  }
  const specMaps = rows.map((r) => safeJson<Record<string, unknown>>(r.specs, {}));
  const keys = [...new Set(specMaps.flatMap((m) => Object.keys(m)))];
  const row = (label: string, fn: (p: any, i: number) => unknown) => html`<tr><th scope="row">${label}</th>${rows.map((p, i) => html`<td>${fn(p, i) as any}</td>`)}</tr>`;
  const yn = (v: unknown) => (v ? html`<span class="badge badge-ok">Yes</span>` : html`<span class="badge">No</span>`);
  const body = html`<div class="container">${breadcrumb([{ label: 'Home', href: '/' }, { label: 'Compare products' }])}<h1>Compare products</h1>
  ${rows.length < 1 ? emptyState('Nothing to compare yet', 'Tick the "Compare" box on product cards (up to 4), then open the compare tray.', { href: '/search', label: 'Browse products' }, 'scale') : html`
  <div class="table-wrap"><table class="table cmp-table"><thead><tr><th></th>${rows.map((p) => html`<th><a href="${productUrl(p)}"><img src="${imgUrl(p.image_key)}" alt="" style="width:140px;height:140px;object-fit:cover;border-radius:10px"></a></th>`)}</tr></thead><tbody>
  ${row('Product', (p) => html`<a class="bold" href="${productUrl(p)}">${p.title}</a>`)}
  ${row('Price', (p) => html`<span class="price-now">${usd(p.base_price)}</span>${p.max_price && p.max_price > p.base_price ? ` - ${usd(p.max_price)}` : ''}`)}
  ${row('Price tiers', (p) => (tiers.get(p.id) || []).map((t) => html`<div class="small">${t.min_qty}${t.max_qty ? '-' + t.max_qty : '+'}: <b>${usd(t.price)}</b></div>`))}
  ${row('Min. order', (p) => `${p.moq} ${p.unit || 'piece'}`)}
  ${row('Sold', (p) => (p.sold_count || 0).toLocaleString('en-US'))}
  ${row('Rating', (p) => ratingStars(p.rating, p.rating_count))}
  ${row('Lead time', (p) => (p.lead_time_days ? p.lead_time_days + ' days' : '-'))}
  ${row('Customizable', (p) => yn(p.customizable))}${row('Instant order', (p) => yn(p.instant_order))}
  ${row('Supplier', (p) => html`<a href="/${p.vendor_slug}">${p.vendor_name}</a>`)}
  ${row('Verified', (p) => yn(p.vendor_verified))}${row('Trade Assurance', (p) => yn(p.vendor_ta))}
  ${row('Location', (p) => p.vendor_country || '-')}${row('Years', (p) => (p.vendor_year ? yearsOf(p.vendor_year) + ' yrs' : '-'))}
  ${keys.map((k) => row(k, (_p, i) => (specMaps[i][k] != null ? String(specMaps[i][k]) : '-')))}
  <tr><th></th>${rows.map((p) => html`<td><a class="btn btn-primary btn-sm" href="${productUrl(p)}">View product</a></td>`)}</tr>
  </tbody></table></div>`}</div>`;
  return render(c, { title: 'Compare products', body });
});

/* ------------------------------------------------------------------- API */
const suggestH = async (c: C) => {
  const q = (c.req.query('q') || '').trim().slice(0, 60);
  const store = (c.req.query('store') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60);
  const words = queryWords(q);
  if (!words.length || (!store && q.length < 2)) return c.json({ suggestions: [] });
  const db = c.env.DB, l = like(q);
  // products: any word matches, all-words and title matches first; typo slack when nothing matches
  const products = async (m: TextMatch) => (await db.prepare(`SELECT p.id, p.title, p.slug, p.base_price, (SELECT r2_key FROM product_images i WHERE i.product_id=p.id ORDER BY i.sort, i.id LIMIT 1) AS k
    FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE ${PRODUCT_VISIBLE} ${store ? 'AND v.slug=?' : ''} AND ${m.where}
    ORDER BY ${m.score} DESC, p.sold_count DESC LIMIT 8`).bind(...(store ? [store] : []), ...m.params, ...m.scoreParams).all<any>()).results;
  const multi = words.length > 1;
  const [pr0, all, su, ca] = await Promise.all([
    products(textMatch(words, 1)),
    multi ? products(textMatch(words, 0)) : Promise.resolve([] as any[]),
    store ? Promise.resolve([]) : db.prepare(`SELECT slug, company_name FROM vendors WHERE status='active' AND approval_status='approved' AND company_name LIKE ? ESCAPE '\\' ORDER BY verified DESC LIMIT 3`).bind(l).all<any>().then((r) => r.results),
    store ? Promise.resolve([]) : db.prepare(`SELECT slug, name FROM categories WHERE ${words.map(() => `name LIKE ? ESCAPE '\\'`).join(' OR ')} LIMIT 3`).bind(...words.map(like)).all<any>().then((r) => r.results),
  ]);
  // order: every word matches > any word matches > close spellings ("wach" -> watch).
  // When the words don't all match as typed (likely a typo), close spellings go first ("smrt watch" -> smart watch).
  let prT: any[] = [];
  const allFound = !multi || all.length > 0;
  if (pr0.length < 8 || !allFound) {
    const vid = store ? (await db.prepare(`SELECT id FROM vendors WHERE slug=?`).bind(store).first<{ id: number }>())?.id : undefined;
    const t = store && !vid ? null : await typoMatch(db, words, vid);
    if (t) prT = await products(t);
  }
  const seen = new Set<number>(), pr: any[] = [];
  for (const x of allFound ? [...all, ...pr0, ...prT] : [...prT, ...pr0]) if (!seen.has(x.id) && pr.length < 8) { seen.add(x.id); pr.push(x); }
  const base = store ? '/' + store : '';
  const suggestions = [
    { text: q, type: 'search', href: (store ? base + '/products' : '/search') + '?q=' + encodeURIComponent(q) },
    ...ca.map((x: any) => ({ text: x.name, type: 'category', href: '/c/' + x.slug })),
    ...pr.map((x: any) => ({ text: x.title, type: 'product', href: store ? `${base}/product/${x.id}` : productUrl(x), image: x.k ? imgUrl(x.k) : undefined, price: usd(x.base_price) })),
    ...su.map((x: any) => ({ text: x.company_name, type: 'supplier', href: '/' + x.slug + '/' })),
  ];
  c.header('Cache-Control', 'public, max-age=60');
  return c.json({ suggestions, words, similar: (!pr0.length || !allFound) && pr.length > 0 });
};
app.get('/api/suggest', suggestH);
app.get('/suggest.json', suggestH); // alias (a catch-all /api/* 404 may shadow /api/suggest)

const menuH = async (c: C) => {
  const cats = await loadCategories(c.env.DB);
  c.header('Cache-Control', 'public, max-age=300');
  return c.json({ categories: cats.map((t) => ({ id: t.id, slug: t.slug, name: t.name, icon: categoryIcon(t.slug).value, children: (t.children || []).map((s) => ({ id: s.id, slug: s.slug, name: s.name })) })) });
};
app.get('/api/menu', menuH);
app.get('/menu.json', menuH);

/* ---------------------------------------------------------------- STATIC */
const faq = (q: string, a: string, id?: string) => html`<details ${id ? raw(`id="${id}"`) : ''}><summary>${q}</summary><p class="muted" style="margin-top:8px">${a}</p></details>`;

app.get('/help', (c) => {
  const body = html`<div class="static-hero"><div class="container"><span class="eyebrow">Support</span><h1>Help Center</h1><p>Answers to common questions about buying, selling, payments and shipping on B Luxury.</p></div></div>
  <div class="container">
    <div class="grid cols-4" style="margin-bottom:24px">
      <a class="card feature card-hover" href="#ta">${icon('shield')}<h3>Trade Assurance</h3><p class="muted small">How escrow payments protect you.</p></a>
      <a class="card feature card-hover" href="#shipping">${icon('truck')}<h3>Shipping</h3><p class="muted small">Delivery times, tracking and costs.</p></a>
      <a class="card feature card-hover" href="#selling">${icon('store')}<h3>Selling</h3><p class="muted small">Open a store and list products.</p></a>
      <a class="card feature card-hover" href="#disputes">${icon('help')}<h3>Disputes</h3><p class="muted small">Refunds and issue resolution.</p></a>
    </div>
    <div class="faq container-narrow" style="padding:0">
      ${faq('How does Trade Assurance work?', 'When you pay for an order the money is held in escrow by B Luxury. The supplier ships, you confirm delivery, and only then is the payment released. If goods are late or not as agreed you can open a dispute for a refund.', 'ta')}
      ${faq('What is MOQ?', 'MOQ means minimum order quantity: the smallest number of units a supplier will sell in one order. Prices usually drop as quantity grows (tiered pricing).')}
      ${faq('How do I request a quotation?', 'Use Request for Quotation to describe the product, quantity and target price. Verified suppliers send quotes that you can compare in one place.')}
      ${faq('How long does shipping take?', 'Each product shows a lead time (production and packing) plus transit time. Final shipping fees are calculated at checkout and you get tracking once the order ships.', 'shipping')}
      ${faq('How do I become a supplier?', 'Create a seller account, add your company profile and publish products. You instantly get a public store link you can share with customers.', 'selling')}
      ${faq('What if my order has a problem?', 'Open the order and choose "Report a problem" within the protection period. Our team reviews evidence from both sides and refunds from escrow when appropriate.', 'disputes')}
      ${faq('What is B Luxury?', 'A multi-vendor wholesale marketplace connecting buyers with verified manufacturers and traders.', 'about')}
    </div>
    <p class="center-text" style="margin:28px 0">Still need help? <a href="/messages" style="color:var(--brand);font-weight:600">Message us</a></p>
  </div>`;
  return render(c, { title: 'Help Center', body });
});

/* ---------------------------------------------------------- legal pages */
const legal = (c: any, title: string, eyebrow: string, sections: [string, string][]) => render(c, {
  title,
  body: html`<div class="static-hero"><div class="container"><span class="eyebrow">${eyebrow}</span><h1>${title}</h1><p>Last updated: 3 December 2026</p></div></div>
  <div class="container container-narrow legal">${sections.map(([h, p]) => html`<h2>${h}</h2><p>${p}</p>`)}
    <p class="muted">Questions? <a href="/messages">Message us</a> or visit the <a href="/help">Help Center</a>.</p></div>`,
});

app.get('/privacy', (c) => legal(c, 'Privacy Policy', 'Your data', [
  ['What we collect', 'Your name, email or username, phone number, shipping addresses, orders, messages with suppliers, and the sign-in methods you use. If you sign in with Google or LinkedIn we receive your name, email address and an account ID from them. If you sign in with WhatsApp we receive the phone number that sent the sign-in code. Fingerprint and Face ID never leave your phone: we only store a public key that cannot be used to recreate them.'],
  ['Why we use it', 'To create and secure your account, process and deliver orders, hold payments in escrow, let you chat with suppliers, send order notifications you ask for, and prevent fraud and abuse.'],
  ['Who we share it with', 'The supplier of an order receives the name, phone number and address needed to ship it. We use Cloudflare to host the site and store data. We do not sell your personal data and do not share it for advertising.'],
  ['Cookies', 'We use a few necessary cookies: to keep you signed in, remember your cart, protect forms against forgery, and show guest orders to the browser that placed them. We do not use advertising or tracking cookies.'],
  ['Guest orders', 'If you buy without an account, your order is linked to a private cookie in that browser and to the phone number you gave. If you later sign in with WhatsApp on that number, those orders move into your account.'],
  ['Keeping and deleting data', 'We keep account and order data while your account is open and as long as needed for orders, refunds, disputes and legal duties. You can ask us to delete your account and personal data at any time by messaging us; we will remove it unless we must keep it by law.'],
  ['Your choices', 'You can update your profile and addresses, add or remove sign-in methods and passkeys in My account, and turn notifications off in your browser or app settings.'],
]));

app.get('/terms', (c) => legal(c, 'Terms of Service', 'The rules', [
  ['About B Luxury', 'B Luxury is a marketplace that connects buyers with independent suppliers. Suppliers are responsible for their products, descriptions, prices and shipping.'],
  ['Your account', 'Keep your sign-in methods safe. You are responsible for activity on your account. Tell us at once if you think someone else has used it. We may suspend accounts that break these terms or the law.'],
  ['Orders and payments', 'When you place an order, the payment is held in Trade Assurance escrow and released to the supplier only after you confirm receipt, or after a dispute is resolved. Prices, minimum quantities and delivery times are set by each supplier.'],
  ['Refunds and disputes', 'If an order is not shipped or does not match what was agreed, request a refund from the order page. We review evidence from both sides and decide on the escrowed payment.'],
  ['Suppliers', 'Suppliers must give accurate information, sell only goods they are allowed to sell, ship on time, and follow applicable laws. New businesses are reviewed before their store goes public.'],
  ['Not allowed', 'Illegal, counterfeit or unsafe goods; fraud; misusing other people\'s data; attacking or overloading the site; and attempts to get around escrow.'],
  ['Liability', 'The site is provided as is. To the extent the law allows, B Luxury is not liable for indirect losses or for the acts of suppliers or buyers, beyond the escrowed amount of the order concerned.'],
  ['Changes', 'We may update these terms. The date at the top shows the latest version; using the site after a change means you accept it.'],
]));

app.get('/dropshipping', (c) => {
  const body = html`<div class="static-hero"><div class="container"><span class="eyebrow">Sell without inventory</span><h1>Dropshipping with B Luxury</h1><p>Sell without holding inventory. Pick products from verified suppliers, and they ship directly to your customers.</p><a class="btn btn-gold btn-lg" href="/search?instant=1">Browse instant-order products</a></div></div>
  <div class="container"><div class="grid cols-3">
    <div class="card feature">${icon('search')}<h3>1. Find products</h3><p class="muted">Filter for instant-order items with low MOQ, ready to ship in days.</p></div>
    <div class="card feature">${icon('cart')}<h3>2. Order per customer</h3><p class="muted">Place small orders with your customer's address as the destination.</p></div>
    <div class="card feature">${icon('truck')}<h3>3. Supplier ships</h3><p class="muted">Track the parcel and keep your margin. Trade Assurance covers every order.</p></div>
  </div>
  <section class="section">${sectionHead('Why drop-ship with us')}<div class="grid cols-2"><div class="card card-pad"><ul><li>Low minimums, many at MOQ 1-10</li><li>Verified suppliers with on-time delivery stats</li><li>Escrow-protected payments</li></ul></div><div class="card card-pad"><ul><li>Sample orders before you commit</li><li>Chat with suppliers about branded packaging</li><li>Tiered pricing as you scale</li></ul></div></div></section>
  <div class="center-text"><a class="btn btn-primary btn-lg" href="/search?instant=1&amp;moq=10">Start sourcing</a></div></div>`;
  return render(c, { title: 'Dropshipping', body });
});

app.get('/verified', async (c) => {
  const r = await c.env.DB.prepare(`${SUPPLIER_SELECT} AND v.verified=1 ORDER BY v.rating DESC, v.rating_count DESC LIMIT 6`).all<SupplierCardData>();
  const sup = await withThumbs(c.env.DB, r.results);
  const body = html`<div class="static-hero"><div class="container"><span class="eyebrow">Trust &amp; verification</span><h1>Verified manufacturers</h1><p>Every verified supplier passes an on-site or document audit of business licence, production capacity and compliance.</p><a class="btn btn-gold btn-lg" href="/search?verified=1">Shop verified products</a></div></div>
  <div class="container">
    <div class="grid cols-4"><div class="card feature">${icon('check')}<h3>Licence checked</h3><p class="muted small">Business registration validated.</p></div><div class="card feature">${icon('factory')}<h3>Factory reviewed</h3><p class="muted small">Capacity, staff and equipment verified.</p></div><div class="card feature">${icon('star')}<h3>Performance tracked</h3><p class="muted small">On-time rate and response time monitored.</p></div><div class="card feature" id="ta">${icon('shield')}<h3>Trade Assurance</h3><p class="muted small">Escrow protection on every order.</p></div></div>
    <section class="section">${sectionHead('Top verified suppliers', ['/suppliers?verified=1', 'See all'])}${sup.length ? html`<div class="grid cols-3">${sup.map((s) => supplierCard(s))}</div>` : emptyState('No verified suppliers yet', '', { href: '/suppliers', label: 'Browse suppliers' })}</section>
    <div class="card card-pad center-text"><h2>Want a verified badge?</h2><p class="muted">Open a store, then apply for verification from your seller center.</p><a class="btn btn-primary" href="/signup?as=seller">Become a supplier</a></div>
  </div>`;
  return render(c, { title: 'Verified manufacturers', body });
});

export default app;
