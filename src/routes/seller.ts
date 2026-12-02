import { pushLive } from '../do/notify';
import { appsOrigin } from '../lib/appsurl';
import { purgeUnused } from '../lib/mediaclean';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { requireRole, csrfCheck } from '../lib/session';
import { slugify } from '../lib/reserved';
import { raw } from '../lib/html';
import { icon } from '../views/ui';
import { qrSvg } from '../views/seller/qr';
import {
  sellerPage, type VendorRow, safeKey, isHex, parseJson, html,
} from '../views/seller/ui';
import { dashboardBody } from '../views/seller/dashboard';
import {
  productsListBody, productFormBody, emptyForm, type FormVals, type Cat, type ProdRow,
} from '../views/seller/products';
import {
  ordersBody, rfqBody, inquiriesBody, storeBody, storeFormFrom, onboardingBody, analyticsBody, type OrderRow, type RfqRow,
} from '../views/seller/pages';

type C = Context<AppEnv>;
const app = new Hono<AppEnv>();
const VENDORS = new WeakMap<Request, VendorRow>();
const vendorOf = (c: C) => VENDORS.get(c.req.raw)!;

/* ---------- guards: vendor role, CSRF on POST, load vendor ---------- */
app.use('/seller', requireRole('vendor', { adminToo: false }));
app.use('/seller/*', requireRole('vendor', { adminToo: false }));
app.use('/seller', csrfCheck);
app.use('/seller/*', csrfCheck);
const loadVendor = async (c: C, next: () => Promise<void>) => {
  const u = c.get('user')!;
  const v = await c.env.DB.prepare('SELECT * FROM vendors WHERE user_id = ?').bind(u.id).first<VendorRow>();
  if (!v) return c.html('<h1>403 — No seller account</h1><p><a href="/">Back to B Luxury</a></p>', 403);
  if (v.status === 'suspended') return c.html('<h1>Your store is suspended</h1><p>Please contact B Luxury support.</p><p><a href="/">Back to B Luxury</a></p>', 403);
  VENDORS.set(c.req.raw, v);
  await next();
};
app.use('/seller', loadVendor);
app.use('/seller/*', loadVendor);

/* ---------- helpers ---------- */
const nf = (c: C) => c.html('<h1>404 — Not found</h1><p><a href="/seller">Back to Seller Center</a></p>', 404);
const origin = (c: C) => new URL(c.req.url).origin;
const flashOf = (c: C) => ({ ok: c.req.query('ok')?.slice(0, 200), err: c.req.query('err')?.slice(0, 200) });
const intOr = (s: unknown, d: number) => { const n = parseInt(String(s ?? ''), 10); return Number.isFinite(n) ? n : d; };
const str = (f: FormData, k: string, max = 500) => String(f.get(k) ?? '').trim().slice(0, max);
const strs = (f: FormData, k: string) => f.getAll(k).map((v) => String(v));
function toCents(s: string): number | null {
  if (!s.trim()) return null;
  const n = Math.round(parseFloat(s.replace(/[$,\s]/g, '')) * 100);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
async function emit(c: C, ev: Parameters<AppEnv['Bindings']['EVENTS']['send']>[0]) {
  try { await c.env.EVENTS.send(ev); } catch { /* queue optional */ }
}
const page = (c: C, active: string, title: string, body: ReturnType<typeof html>, extra: { flash?: { ok?: string; err?: string }; badges?: Record<string, number> } = {}) =>
  c.html(sellerPage({ title, active, vendor: vendorOf(c), user: c.get('user'), csrf: c.get('csrf'), body, flash: extra.flash ?? flashOf(c), badges: extra.badges }));
const back = (c: C, path: string, kind: 'ok' | 'err', msg: string) => c.redirect(`${path}${path.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`, 303);

const getCats = async (c: C) => (await c.env.DB.prepare('SELECT id, name, parent_id FROM categories ORDER BY COALESCE(parent_id,0), sort, name').all<Cat>()).results;


/* ================= My app: install QR + Android package kit ================= */
const pkgId = (slug: string) => 'com.bluxury.' + (/^[a-z]/.test(slug) ? slug : 's' + slug).replace(/[^a-z0-9]+/g, '_').replace(/_+$/, '');
function twaConfig(c: C) {
  const v = vendorOf(c) as VendorRow & { logo_key?: string | null; theme_color?: string | null }, o = appsOrigin(origin(c));
  const ext = (v.logo_key || '').split('.').pop()?.toLowerCase();
  const icon = v.logo_key && ext === 'png' ? o + '/media/' + v.logo_key : o + '/icons/shopper-512.png';
  const theme = isHex(v.theme_color) && v.theme_color.toLowerCase() !== '#ff6a00' ? v.theme_color : '#0a5c4c';
  return {
    cfg: {
      packageId: pkgId(v.slug), host: new URL(o).host, name: v.company_name, launcherName: v.company_name.slice(0, 12),
      display: 'standalone', themeColor: theme, themeColorDark: theme, navigationColor: theme, navigationColorDark: theme, backgroundColor: '#ffffff',
      enableNotifications: false, startUrl: `/${v.slug}/`, iconUrl: icon, maskableIconUrl: icon, webManifestUrl: `${o}/${v.slug}/manifest.webmanifest`,
      appVersion: '1.0.0', appVersionCode: 1, signingKey: { path: './android.keystore', alias: 'android' }, fallbackType: 'customtabs',
      minSdkVersion: 21, orientation: 'default', isChromeOSOnly: false, isMetaQuest: false, fullScopeUrl: `${o}/${v.slug}/`,
    },
    v, o, pngLogo: !!(v.logo_key && ext === 'png'),
  };
}
app.get('/seller/app/twa-manifest.json', (c) => {
  const { cfg } = twaConfig(c);
  return new Response(JSON.stringify(cfg, null, 2), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="twa-manifest.json"`, 'Cache-Control': 'no-store' } });
});
app.get('/seller/app', (c) => {
  const { cfg, v, o, pngLogo } = twaConfig(c);
  const link = `${o}/${v.slug}/`;
  const pwab = 'https://www.pwabuilder.com/reportcard?site=' + encodeURIComponent(link);
  const body = html`<div class="s-head"><h1>My app</h1><p class="muted">Your store is its own installable app, with your logo, only your products, its own cart and its own menu. Shoppers never see the B Luxury marketplace inside it.</p></div>
  <div class="s-grid2">
    <section class="card card-pad"><h2>1. Share the app link</h2>
      <p>Open this link on a phone and tap <b>Install app</b> (Android/Chrome) or <b>Share &rarr; Add to Home Screen</b> (iPhone).</p>
      <div class="s-copy"><input class="input" readonly value="${link}" aria-label="App link"><button class="btn btn-primary" type="button" data-copy-link="${link}">Copy</button></div>
      <div class="s-qr">${raw(qrSvg(link, 190))}<p class="small muted">Scan to open your store app.</p></div>
      <div class="row"><a class="btn btn-outline" target="_blank" rel="noopener" href="/${v.slug}">Open my store</a></div>
    </section>
    <section class="card card-pad"><h2>2. Android package (.aab / .apk) for Google Play</h2>
      <p>Wrap your store app as a real Android app (Trusted Web Activity). Use either method:</p>
      <ol class="small">
        <li><b>Easiest:</b> press <i>Create Android package</i>. PWABuilder opens with your store link filled in; choose <b>Android</b> &rarr; <b>Google Play (.aab)</b> and download the signed package.</li>
        <li><b>Command line (Bubblewrap):</b> download the config below, then run
          <pre class="s-pre">npm i -g @bubblewrap/cli
bubblewrap init --manifest=${cfg.webManifestUrl}
bubblewrap build</pre>
          This produces <code>app-release-bundle.aab</code> (Play Store) and <code>app-release-signed.apk</code> (direct install).</li>
      </ol>
      <div class="row"><a class="btn btn-gold" target="_blank" rel="noopener" href="${pwab}">${icon('install')} Create Android package</a><a class="btn btn-outline" href="/seller/app/twa-manifest.json" download>Download config (twa-manifest.json)</a></div>
      <p class="small muted" style="margin-top:10px">Package id: <code>${cfg.packageId}</code>. ${pngLogo ? '' : raw('Play Store needs a 512x512 PNG icon: upload your logo as PNG in <a href="/seller/store">Store</a> (until then the B Luxury icon is used in the config).')}</p>
    </section>
    <section class="card card-pad"><h2>3. Updates are automatic</h2>
      <p>The Android app and the installed web app both load your live store, so new products, price changes and every B Luxury improvement appear without rebuilding. When a new version of the platform is released, shoppers see an <b>Update</b> button inside your app.</p>
      <p class="small muted">You only rebuild the .aab if you change the app name, icon or colour.</p>
    </section>
  </div>`;
  return page(c, 'app', 'My app', body);
});

/* ================= dashboard ================= */
app.get('/seller', async (c) => {
  const v = vendorOf(c), db = c.env.DB;
  const one = async (sql: string, ...b: unknown[]) => (await db.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;
  const [products, orders, pendingOrders, inquiries, views7, prodWithImg] = await Promise.all([
    one("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status!='archived'", v.id),
    one('SELECT COUNT(*) n FROM orders WHERE vendor_id=?', v.id),
    one("SELECT COUNT(*) n FROM orders WHERE vendor_id=? AND status='paid'", v.id),
    one('SELECT COUNT(*) n FROM conversations WHERE vendor_id=?', v.id),
    one("SELECT COUNT(*) n FROM page_views WHERE vendor_id=? AND day >= date('now','-6 days')", v.id),
    one("SELECT COUNT(*) n FROM products WHERE vendor_id=? AND status='active'", v.id),
  ]);
  const rfq = await countRfq(c, v.id, false);
  const recentOrders = (await db.prepare(`SELECT o.id, o.status, o.total, o.created_at, COALESCE(u.full_name,u.username) buyer FROM orders o JOIN users u ON u.id=o.buyer_id WHERE o.vendor_id=? ORDER BY o.id DESC LIMIT 5`).bind(v.id).all<{ id: number; status: string; total: number; created_at: string; buyer: string }>()).results;
  const topProducts = (await db.prepare(`SELECT p.id, p.title, COUNT(*) views FROM page_views pv JOIN products p ON p.id=pv.product_id WHERE pv.vendor_id=? AND pv.day >= date('now','-29 days') GROUP BY p.id ORDER BY views DESC LIMIT 5`).bind(v.id).all<{ id: number; title: string; views: number }>()).results;
  const body = dashboardBody({
    vendor: v, origin: origin(c), kpi: { products, orders, rfq, inquiries, views7, pendingOrders },
    checklist: { logo: !!v.logo_key, banner: !!v.banner_key, product: prodWithImg > 0, profile: !!(v.description && v.country && v.year_established) },
    recentOrders, topProducts, welcome: c.req.query('welcome') === '1',
  });
  return page(c, 'dashboard', 'Dashboard', body, { badges: { orders: pendingOrders, rfq } });
});

const RFQ_MATCH = `(r.category_id IS NULL
  OR NOT EXISTS (SELECT 1 FROM products WHERE vendor_id=?1 AND category_id IS NOT NULL)
  OR r.category_id IN (SELECT category_id FROM products WHERE vendor_id=?1 AND category_id IS NOT NULL)
  OR r.category_id IN (SELECT c.parent_id FROM products p JOIN categories c ON c.id=p.category_id WHERE p.vendor_id=?1 AND c.parent_id IS NOT NULL)
  OR r.category_id IN (SELECT c2.id FROM categories c2 WHERE c2.parent_id IN (SELECT category_id FROM products WHERE vendor_id=?1 AND category_id IS NOT NULL)))`;
async function countRfq(c: C, vid: number, all: boolean) {
  const r = await c.env.DB.prepare(`SELECT COUNT(*) n FROM rfqs r WHERE r.status='open' AND ${all ? '?1=?1' : RFQ_MATCH} AND NOT EXISTS (SELECT 1 FROM rfq_quotes q WHERE q.rfq_id=r.id AND q.vendor_id=?1)`).bind(vid).first<{ n: number }>();
  return r?.n ?? 0;
}

/* ================= products ================= */
const PAGE = 20;
app.get('/seller/products', async (c) => {
  const v = vendorOf(c), db = c.env.DB;
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const status = ['active', 'draft', 'archived'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : '';
  const pg = Math.max(1, intOr(c.req.query('page'), 1));
  const where = ['p.vendor_id = ?'], binds: unknown[] = [v.id];
  if (q) { where.push("(p.title LIKE ? ESCAPE '\\')"); binds.push('%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%'); }
  if (status) { where.push('p.status = ?'); binds.push(status); }
  const total = (await db.prepare(`SELECT COUNT(*) n FROM products p WHERE ${where.join(' AND ')}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
  const rows = (await db.prepare(`SELECT p.id, p.title, p.status, p.base_price, p.moq, p.unit, p.stock, p.sold_count, p.created_at, c.name cat,
      (SELECT r2_key FROM product_images WHERE product_id=p.id ORDER BY sort, id LIMIT 1) img,
      (SELECT COUNT(*) FROM page_views pv WHERE pv.product_id=p.id AND pv.day >= date('now','-29 days')) views
      FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, PAGE, (pg - 1) * PAGE).all<ProdRow>()).results;
  const cnt = (await db.prepare('SELECT status, COUNT(*) n FROM products WHERE vendor_id=? GROUP BY status').bind(v.id).all<{ status: string; n: number }>()).results;
  const counts: Record<string, number> = {}; cnt.forEach((r) => { counts[r.status] = r.n; });
  return page(c, 'products', 'Products', productsListBody({ rows, q, status, page: pg, pages: Math.ceil(total / PAGE), total, csrf: c.get('csrf'), counts }));
});

app.post('/seller/products/bulk', async (c) => {
  const v = vendorOf(c), f = await c.req.formData();
  const ids = [...new Set(strs(f, 'ids').map((s) => intOr(s, 0)).filter((n) => n > 0))].slice(0, 200);
  const map: Record<string, string> = { archive: 'archived', activate: 'active', draft: 'draft' };
  if (str(f, 'action', 20) === 'delete' && ids.length) return back(c, '/seller/products', 'ok', deletedMsg(await deleteProducts(c, v.id, ids)));
  const st = map[str(f, 'action', 20)];
  if (!st || !ids.length) return back(c, '/seller/products', 'err', 'Select at least one product.');
  await c.env.DB.prepare(`UPDATE products SET status=? WHERE vendor_id=? AND id IN (${ids.map(() => '?').join(',')})`).bind(st, v.id, ...ids).run();
  for (const id of ids.slice(0, 50)) await emit(c, { type: 'product.upsert', productId: id });
  return back(c, '/seller/products', 'ok', `${ids.length} product(s) updated.`);
});

/** Background work that must not slow the response (R2 clean-up). */
function later(c: C, p: Promise<unknown>) { try { c.executionCtx.waitUntil(p.catch(() => {})); } catch { p.catch(() => {}); } }

/** Permanently delete products and their photos (in D1 and R2). Products that have orders are archived instead, because order records need them. */
async function deleteProducts(c: C, vid: number, ids: number[]): Promise<{ deleted: number; archived: number }> {
  const db = c.env.DB;
  let deleted = 0, archived = 0;
  for (const id of ids) {
    if (!(await db.prepare('SELECT 1 x FROM products WHERE id=? AND vendor_id=?').bind(id, vid).first())) continue;
    if (await db.prepare('SELECT 1 x FROM order_items WHERE product_id=? LIMIT 1').bind(id).first()) {
      await db.prepare("UPDATE products SET status='archived' WHERE id=? AND vendor_id=?").bind(id, vid).run();
      archived++;
      continue;
    }
    const keys = (await db.prepare('SELECT r2_key FROM product_images WHERE product_id=?').bind(id).all<{ r2_key: string }>()).results.map((r) => r.r2_key);
    await db.batch([
      db.prepare('UPDATE conversations SET product_id=NULL WHERE product_id=?').bind(id),
      db.prepare('DELETE FROM products WHERE id=? AND vendor_id=?').bind(id, vid),
    ]);
    later(c, purgeUnused(c.env, keys));
    deleted++;
  }
  for (const id of ids.slice(0, 50)) await emit(c, { type: 'product.upsert', productId: id });
  return { deleted, archived };
}
const deletedMsg = (r: { deleted: number; archived: number }) =>
  [r.deleted ? `${r.deleted} product(s) and their photos deleted.` : '', r.archived ? `${r.archived} product(s) have orders, so they were archived instead.` : ''].filter(Boolean).join(' ') || 'Nothing to delete.';

app.post('/seller/products/:id/delete', async (c) => {
  const v = vendorOf(c), id = intOr(c.req.param('id'), 0);
  const r = await deleteProducts(c, v.id, [id]);
  if (!r.deleted && !r.archived) return nf(c);
  return back(c, '/seller/products', 'ok', deletedMsg(r));
});

app.post('/seller/products/:id/archive', async (c) => {
  const v = vendorOf(c), id = intOr(c.req.param('id'), 0);
  const r = await c.env.DB.prepare("UPDATE products SET status='archived' WHERE id=? AND vendor_id=?").bind(id, v.id).run();
  if (!r.meta.changes) return nf(c);
  await emit(c, { type: 'product.upsert', productId: id });
  return back(c, '/seller/products', 'ok', 'Product archived.');
});

interface Parsed { vals: FormVals; error?: string; db?: {
  category_id: number; title: string; description: string; specs: string; moq: number; unit: string; base_price: number; old_price: number | null; sample_price: number | null;
  stock: number; lead: number; customizable: number; instant: number; status: string;
  tiers: { min: number; max: number | null; price: number }[]; variants: { name: string; options: string }[]; images: string[];
} }

async function parseProduct(c: C, f: FormData): Promise<Parsed> {
  const vals: FormVals = {
    title: str(f, 'title', 140), category_id: str(f, 'category_id', 12), description: str(f, 'description', 8000), moq: str(f, 'moq', 9) || '1', unit: str(f, 'unit', 20) || 'piece',
    old_price: str(f, 'old_price', 14), sample_price: str(f, 'sample_price', 14), stock: str(f, 'stock', 9) || '1000', lead_time_days: str(f, 'lead_time_days', 5) || '7',
    customizable: f.get('customizable') === '1', instant_order: f.get('instant_order') === '1',
    status: ['active', 'draft', 'archived'].includes(str(f, 'status', 10)) ? str(f, 'status', 10) : 'active',
    specs: [], tiers: [], variants: [], images: [],
  };
  const sk = strs(f, 'spec_k'), sv = strs(f, 'spec_v');
  sk.forEach((k, i) => { if (k.trim() || (sv[i] ?? '').trim()) vals.specs.push([k.trim().slice(0, 60), (sv[i] ?? '').trim().slice(0, 200)]); });
  vals.specs = vals.specs.slice(0, 40); if (!vals.specs.length) vals.specs.push(['', '']);
  const tmin = strs(f, 'tier_min'), tmax = strs(f, 'tier_max'), tp = strs(f, 'tier_price');
  tp.forEach((p, i) => { if (p.trim() || (tmin[i] ?? '').trim()) vals.tiers.push({ min: (tmin[i] ?? '').trim(), max: (tmax[i] ?? '').trim(), price: p.trim() }); });
  vals.tiers = vals.tiers.slice(0, 10); if (!vals.tiers.length) vals.tiers.push({ min: vals.moq, max: '', price: '' });
  const vn = strs(f, 'var_name'), vo = strs(f, 'var_opts');
  vn.forEach((n, i) => { if (n.trim() || (vo[i] ?? '').trim()) vals.variants.push({ name: n.trim().slice(0, 40), opts: (vo[i] ?? '').trim().slice(0, 400) }); });
  vals.variants = vals.variants.slice(0, 10);
  vals.images = [...new Set(strs(f, 'image').map(safeKey).filter((k): k is string => !!k))].slice(0, 12);
  if (f.has('id_hint')) vals.id = intOr(f.get('id_hint'), 0);

  const err = (error: string): Parsed => ({ vals, error });
  if (!vals.title) return err('Please enter a product title.');
  const catId = intOr(vals.category_id, 0);
  if (!catId || !(await c.env.DB.prepare('SELECT 1 x FROM categories WHERE id=?').bind(catId).first())) return err('Please choose a category.');
  const moq = intOr(vals.moq, 0); if (moq < 1) return err('Minimum order quantity must be at least 1.');
  const tiers: { min: number; max: number | null; price: number }[] = [];
  for (const t of vals.tiers) {
    const price = toCents(t.price);
    if (price == null || Number.isNaN(price) || price <= 0) return err('Every price tier needs a unit price greater than 0.');
    const min = intOr(t.min, moq); if (min < 1) return err('Tier quantities must be 1 or more.');
    const max = t.max ? intOr(t.max, 0) : null;
    if (max !== null && max < min) return err('A tier’s “To qty” cannot be lower than its “From qty”.');
    tiers.push({ min, max, price });
  }
  tiers.sort((a, b) => a.min - b.min);
  tiers.forEach((t, i) => { if (i < tiers.length - 1 && t.max == null) t.max = Math.max(t.min, tiers[i + 1].min - 1); });
  tiers[tiers.length - 1].max = tiers[tiers.length - 1].max ?? null;
  const old = toCents(vals.old_price), sample = toCents(vals.sample_price);
  if (Number.isNaN(old) || Number.isNaN(sample)) return err('Prices must be valid numbers.');
  const stock = intOr(vals.stock, 0), lead = intOr(vals.lead_time_days, 7);
  if (stock < 0 || lead < 0) return err('Stock and lead time cannot be negative.');
  const specs: Record<string, string> = {};
  for (const [k, v] of vals.specs) if (k && v) specs[k] = v;
  const variants = vals.variants.filter((r) => r.name).map((r) => ({ name: r.name, options: JSON.stringify(r.opts.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30)) })).filter((r) => r.options !== '[]');
  return {
    vals,
    db: {
      category_id: catId, title: vals.title, description: vals.description, specs: JSON.stringify(specs), moq, unit: vals.unit, base_price: Math.min(...tiers.map((t) => t.price)),
      old_price: old, sample_price: sample, stock, lead, customizable: vals.customizable ? 1 : 0, instant: vals.instant_order ? 1 : 0, status: vals.status, tiers, variants, images: vals.images,
    },
  };
}

function childStatements(c: C, pid: number, d: NonNullable<Parsed['db']>) {
  const db = c.env.DB;
  return [
    ...d.tiers.map((t) => db.prepare('INSERT INTO price_tiers (product_id,min_qty,max_qty,price) VALUES (?,?,?,?)').bind(pid, t.min, t.max, t.price)),
    ...d.variants.map((r) => db.prepare('INSERT INTO product_variants (product_id,name,options) VALUES (?,?,?)').bind(pid, r.name, r.options)),
    ...d.images.map((k, i) => db.prepare('INSERT INTO product_images (product_id,r2_key,sort) VALUES (?,?,?)').bind(pid, k, i)),
  ];
}

async function createProduct(c: C, vendorId: number, d: NonNullable<Parsed['db']>): Promise<number> {
  const r = await c.env.DB.prepare(`INSERT INTO products (vendor_id,category_id,title,slug,description,specs,moq,unit,base_price,old_price,sample_price,stock,lead_time_days,customizable,instant_order,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(vendorId, d.category_id, d.title, slugify(d.title), d.description, d.specs, d.moq, d.unit, d.base_price, d.old_price, d.sample_price, d.stock, d.lead, d.customizable, d.instant, d.status).run();
  const pid = r.meta.last_row_id as number;
  const st = childStatements(c, pid, d);
  if (st.length) await c.env.DB.batch(st);
  await emit(c, { type: 'product.upsert', productId: pid });
  return pid;
}

app.get('/seller/products/new', async (c) => {
  const v = emptyForm();
  return page(c, 'products', 'Add product', productFormBody({ v, cats: await getCats(c), csrf: c.get('csrf'), action: '/seller/products/new', isNew: true, slug: vendorOf(c).slug }));
});

app.post('/seller/products/new', async (c) => {
  const f = await c.req.formData(), p = await parseProduct(c, f);
  if (!p.db) return c.html(sellerPage({ title: 'Add product', active: 'products', vendor: vendorOf(c), user: c.get('user'), csrf: c.get('csrf'),
    body: productFormBody({ v: p.vals, cats: await getCats(c), csrf: c.get('csrf'), action: '/seller/products/new', isNew: true, error: p.error, slug: vendorOf(c).slug }) }), 422);
  const id = await createProduct(c, vendorOf(c).id, p.db);
  return back(c, `/seller/products/${id}/edit`, 'ok', 'Product published.');
});

async function loadOwned(c: C, id: number): Promise<FormVals | null> {
  const db = c.env.DB, v = vendorOf(c);
  const p = await db.prepare('SELECT * FROM products WHERE id=? AND vendor_id=?').bind(id, v.id).first<Record<string, any>>();
  if (!p) return null;
  const [tiers, vars, imgs] = await Promise.all([
    db.prepare('SELECT min_qty, max_qty, price FROM price_tiers WHERE product_id=? ORDER BY min_qty').bind(id).all<{ min_qty: number; max_qty: number | null; price: number }>(),
    db.prepare('SELECT name, options FROM product_variants WHERE product_id=? ORDER BY id').bind(id).all<{ name: string; options: string }>(),
    db.prepare('SELECT r2_key FROM product_images WHERE product_id=? ORDER BY sort, id').bind(id).all<{ r2_key: string }>(),
  ]);
  const specs = Object.entries(parseJson<Record<string, string>>(p.specs, {}));
  return {
    id, title: p.title, category_id: p.category_id ? String(p.category_id) : '', description: p.description ?? '', moq: String(p.moq), unit: p.unit,
    old_price: p.old_price != null ? (p.old_price / 100).toFixed(2) : '', sample_price: p.sample_price != null ? (p.sample_price / 100).toFixed(2) : '',
    stock: String(p.stock), lead_time_days: String(p.lead_time_days ?? 7), customizable: !!p.customizable, instant_order: !!p.instant_order, status: p.status,
    specs: specs.length ? (specs as [string, string][]) : [['', '']],
    tiers: tiers.results.length ? tiers.results.map((t) => ({ min: String(t.min_qty), max: t.max_qty ? String(t.max_qty) : '', price: (t.price / 100).toFixed(2) })) : [{ min: String(p.moq), max: '', price: (p.base_price / 100).toFixed(2) }],
    variants: vars.results.map((r) => ({ name: r.name, opts: parseJson<string[]>(r.options, []).join(', ') })),
    images: imgs.results.map((r) => r.r2_key),
  };
}

app.get('/seller/products/:id/edit', async (c) => {
  const id = intOr(c.req.param('id'), 0), v = await loadOwned(c, id);
  if (!v) return nf(c);
  return page(c, 'products', 'Edit product', productFormBody({ v, cats: await getCats(c), csrf: c.get('csrf'), action: `/seller/products/${id}/edit`, isNew: false, slug: vendorOf(c).slug }));
});

app.post('/seller/products/:id/edit', async (c) => {
  const id = intOr(c.req.param('id'), 0), vid = vendorOf(c).id, db = c.env.DB;
  if (!(await db.prepare('SELECT 1 x FROM products WHERE id=? AND vendor_id=?').bind(id, vid).first())) return nf(c);
  const f = await c.req.formData(), p = await parseProduct(c, f);
  p.vals.id = id;
  if (!p.db) return c.html(sellerPage({ title: 'Edit product', active: 'products', vendor: vendorOf(c), user: c.get('user'), csrf: c.get('csrf'),
    body: productFormBody({ v: p.vals, cats: await getCats(c), csrf: c.get('csrf'), action: `/seller/products/${id}/edit`, isNew: false, error: p.error, slug: vendorOf(c).slug }) }), 422);
  const d = p.db;
  const before = (await db.prepare('SELECT r2_key FROM product_images WHERE product_id=?').bind(id).all<{ r2_key: string }>()).results.map((r) => r.r2_key);
  await db.batch([
    db.prepare(`UPDATE products SET category_id=?,title=?,slug=?,description=?,specs=?,moq=?,unit=?,base_price=?,old_price=?,sample_price=?,stock=?,lead_time_days=?,customizable=?,instant_order=?,status=? WHERE id=? AND vendor_id=?`)
      .bind(d.category_id, d.title, slugify(d.title), d.description, d.specs, d.moq, d.unit, d.base_price, d.old_price, d.sample_price, d.stock, d.lead, d.customizable, d.instant, d.status, id, vid),
    db.prepare('DELETE FROM price_tiers WHERE product_id=?').bind(id),
    db.prepare('DELETE FROM product_variants WHERE product_id=?').bind(id),
    db.prepare('DELETE FROM product_images WHERE product_id=?').bind(id),
    ...childStatements(c, id, d),
  ]);
  await emit(c, { type: 'product.upsert', productId: id });
  later(c, purgeUnused(c.env, before.filter((k) => !d.images.includes(k))));
  return back(c, `/seller/products/${id}/edit`, 'ok', 'Changes saved.');
});

/* ================= orders ================= */
const TRANSITIONS: Record<string, string> = { paid: 'processing', processing: 'shipped', shipped: 'delivered' };
app.get('/seller/orders', async (c) => {
  const v = vendorOf(c), db = c.env.DB;
  const status = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : '';
  const pg = Math.max(1, intOr(c.req.query('page'), 1)), size = 10;
  const where = status ? 'o.vendor_id=? AND o.status=?' : 'o.vendor_id=?';
  const b: unknown[] = status ? [v.id, status] : [v.id];
  const total = (await db.prepare(`SELECT COUNT(*) n FROM orders o WHERE ${where}`).bind(...b).first<{ n: number }>())?.n ?? 0;
  const base = (await db.prepare(`SELECT o.id,o.status,o.payment_status,o.total,o.subtotal,o.shipping,o.tracking_no,o.created_at,o.shipping_address,o.note,COALESCE(u.full_name,u.username) buyer
    FROM orders o JOIN users u ON u.id=o.buyer_id WHERE ${where} ORDER BY o.id DESC LIMIT ? OFFSET ?`).bind(...b, size, (pg - 1) * size).all<any>()).results;
  const ids = base.map((o) => o.id);
  const ph = ids.map(() => '?').join(',');
  const items = ids.length ? (await db.prepare(`SELECT order_id,title,qty,unit_price,image_key FROM order_items WHERE order_id IN (${ph})`).bind(...ids).all<any>()).results : [];
  const events = ids.length ? (await db.prepare(`SELECT order_id,status,note,created_at FROM order_events WHERE order_id IN (${ph}) ORDER BY id`).bind(...ids).all<any>()).results : [];
  const rows: OrderRow[] = base.map((o) => ({
    ...o, address: parseJson<Record<string, string> | null>(o.shipping_address, null),
    items: items.filter((i: any) => i.order_id === o.id), events: events.filter((e: any) => e.order_id === o.id),
  }));
  const cnt = (await db.prepare('SELECT status, COUNT(*) n FROM orders WHERE vendor_id=? GROUP BY status').bind(v.id).all<{ status: string; n: number }>()).results;
  const counts: Record<string, number> = {}; cnt.forEach((r) => { counts[r.status] = r.n; });
  return page(c, 'orders', 'Orders', ordersBody({ rows, status, page: pg, pages: Math.ceil(total / size), csrf: c.get('csrf'), counts }));
});

app.post('/seller/orders/:id/status', async (c) => {
  const v = vendorOf(c), db = c.env.DB, id = intOr(c.req.param('id'), 0), f = await c.req.formData();
  const o = await db.prepare('SELECT id, status, buyer_id FROM orders WHERE id=? AND vendor_id=?').bind(id, v.id).first<{ id: number; status: string; buyer_id: number }>();
  if (!o) return nf(c);
  const to = str(f, 'status', 20), note = str(f, 'note', 200), tracking = str(f, 'tracking_no', 80);
  if (TRANSITIONS[o.status] !== to) return back(c, '/seller/orders', 'err', `Order #${id} cannot move from ${o.status} to ${to}.`);
  if (to === 'shipped' && !tracking) return back(c, '/seller/orders', 'err', 'A tracking number is required to mark an order as shipped.');
  const stmts = [
    db.prepare("UPDATE orders SET status=?, tracking_no=COALESCE(?, tracking_no), updated_at=datetime('now') WHERE id=? AND vendor_id=? AND status=?").bind(to, to === 'shipped' ? tracking : null, id, v.id, o.status),
    db.prepare('INSERT INTO order_events (order_id,status,note) VALUES (?,?,?)').bind(id, to, to === 'shipped' ? `Tracking: ${tracking}${note ? ' — ' + note : ''}` : note || null),
    db.prepare('INSERT INTO notifications (user_id,kind,body,link) VALUES (?,?,?,?)').bind(o.buyer_id, 'order', `Order #${id} is now ${to}.`, `/orders/${id}`),
  ];
  await db.batch(stmts);
  later(c, pushLive(c.env, o.buyer_id, { kind: 'order', body: `Order #${id} is now ${to}.`, link: `/orders/${id}` }));
  await emit(c, { type: 'order.status', orderId: id, status: to });
  return back(c, '/seller/orders', 'ok', `Order #${id} marked as ${to}.`);
});

/* ================= RFQ ================= */
app.get('/seller/rfq', async (c) => {
  const v = vendorOf(c), all = c.req.query('all') === '1';
  const rows = (await c.env.DB.prepare(`SELECT r.id,r.title,r.description,r.quantity,r.unit,r.target_price,r.ship_to_country,r.created_at,cat.name cat,COALESCE(u.full_name,u.username) buyer,
      q.unit_price q_price,q.moq q_moq,q.lead_time_days q_lead,q.message q_msg,q.status q_status
      FROM rfqs r JOIN users u ON u.id=r.buyer_id LEFT JOIN categories cat ON cat.id=r.category_id LEFT JOIN rfq_quotes q ON q.rfq_id=r.id AND q.vendor_id=?1
      WHERE r.status='open' AND ${all ? '?1=?1' : RFQ_MATCH} ORDER BY (q.id IS NULL) DESC, r.id DESC LIMIT 50`).bind(v.id).all<any>()).results;
  const list: RfqRow[] = rows.map((r) => ({ ...r, quote: r.q_price != null ? { unit_price: r.q_price, moq: r.q_moq, lead_time_days: r.q_lead, message: r.q_msg, status: r.q_status } : null }));
  return page(c, 'rfq', 'RFQ requests', rfqBody({ rows: list, all, csrf: c.get('csrf') }));
});

app.post('/seller/rfq/:id/quote', async (c) => {
  const v = vendorOf(c), db = c.env.DB, id = intOr(c.req.param('id'), 0), f = await c.req.formData();
  const r = await db.prepare("SELECT id, buyer_id, title FROM rfqs WHERE id=? AND status='open'").bind(id).first<{ id: number; buyer_id: number; title: string }>();
  if (!r) return back(c, '/seller/rfq', 'err', 'This RFQ is no longer open.');
  const price = toCents(str(f, 'unit_price', 14));
  if (price == null || Number.isNaN(price) || price <= 0) return back(c, '/seller/rfq', 'err', 'Enter a valid unit price.');
  const moq = intOr(f.get('moq'), 0) || null, lead = f.get('lead_time_days') ? intOr(f.get('lead_time_days'), 0) : null, msg = str(f, 'message', 2000) || null;
  await db.batch([
    db.prepare(`INSERT INTO rfq_quotes (rfq_id,vendor_id,unit_price,moq,lead_time_days,message) VALUES (?,?,?,?,?,?)
      ON CONFLICT(rfq_id,vendor_id) DO UPDATE SET unit_price=excluded.unit_price, moq=excluded.moq, lead_time_days=excluded.lead_time_days, message=excluded.message
      WHERE rfq_quotes.status='sent'`).bind(id, v.id, price, moq, lead, msg),
    db.prepare('INSERT INTO notifications (user_id,kind,body,link) VALUES (?,?,?,?)').bind(r.buyer_id, 'rfq', `${v.company_name} sent a quote for “${r.title}”.`, `/rfq/${id}`),
  ]);
  later(c, pushLive(c.env, r.buyer_id, { kind: 'rfq', body: `${v.company_name} sent a quote for “${r.title}”.`, link: `/rfq/${id}` }));
  return back(c, '/seller/rfq', 'ok', 'Quote sent to the buyer.');
});

/* ================= inquiries ================= */
app.get('/seller/inquiries', async (c) => {
  const rows = (await c.env.DB.prepare(`SELECT cv.id, cv.subject, cv.last_message_at, COALESCE(u.full_name,u.username) buyer, p.title product,
      (SELECT body FROM messages WHERE conversation_id=cv.id ORDER BY id DESC LIMIT 1) snippet, (SELECT COUNT(*) FROM messages WHERE conversation_id=cv.id) n
      FROM conversations cv JOIN users u ON u.id=cv.buyer_id LEFT JOIN products p ON p.id=cv.product_id WHERE cv.vendor_id=? ORDER BY cv.last_message_at DESC LIMIT 100`).bind(vendorOf(c).id).all<any>()).results;
  return page(c, 'inquiries', 'Inquiries', inquiriesBody(rows.map((r) => ({ ...r, snippet: r.snippet ? String(r.snippet).slice(0, 140) : null }))));
});

/* ================= store settings ================= */
function readStoreForm(f: FormData) {
  const certs = str(f, 'certifications', 300).split(',').map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
  const year = intOr(f.get('year_established'), 0);
  return {
    company_name: str(f, 'company_name', 100), tagline: str(f, 'tagline', 140), description: str(f, 'description', 6000), country: str(f, 'country', 60), city: str(f, 'city', 60),
    year: year >= 1800 && year <= 2100 ? year : null, employees: str(f, 'employees', 20), main_categories: str(f, 'main_categories', 200), business_type: str(f, 'business_type', 40) || 'Manufacturer',
    revenue: str(f, 'revenue_range', 40), certs: JSON.stringify(certs), theme: isHex(str(f, 'theme_color', 7)) ? str(f, 'theme_color', 7) : '#0a5c4c',
  };
}
const saveProfile = (c: C, vid: number, s: ReturnType<typeof readStoreForm>) => c.env.DB.prepare(
  `UPDATE vendors SET company_name=?,tagline=?,description=?,country=?,city=?,year_established=?,employees=?,main_categories=?,business_type=?,revenue_range=?,certifications=?,theme_color=? WHERE id=?`)
  .bind(s.company_name, s.tagline || null, s.description || null, s.country || null, s.city || null, s.year, s.employees || null, s.main_categories || null, s.business_type, s.revenue || null, s.certs, s.theme, vid).run();
const saveImages = async (c: C, vid: number, f: FormData) => {
  const old = await c.env.DB.prepare('SELECT logo_key, banner_key FROM vendors WHERE id=?').bind(vid).first<{ logo_key: string | null; banner_key: string | null }>();
  const logo = safeKey(f.get('logo_key')), banner = safeKey(f.get('banner_key'));
  await c.env.DB.prepare('UPDATE vendors SET logo_key=?, banner_key=? WHERE id=?').bind(logo, banner, vid).run();
  // replaced or removed logo/banner files are deleted from R2 too
  later(c, purgeUnused(c.env, [old?.logo_key !== logo ? old?.logo_key : null, old?.banner_key !== banner ? old?.banner_key : null]));
};

app.get('/seller/store', (c) => page(c, 'store', 'My store', storeBody({ f: storeFormFrom(vendorOf(c)), vendor: vendorOf(c), csrf: c.get('csrf'), origin: origin(c) })));
app.post('/seller/store', async (c) => {
  const v = vendorOf(c), f = await c.req.formData(), s = readStoreForm(f);
  if (!s.company_name) {
    const form = { ...storeFormFrom(v), company_name: '', tagline: s.tagline, description: s.description };
    return c.html(sellerPage({ title: 'My store', active: 'store', vendor: v, user: c.get('user'), csrf: c.get('csrf'), body: storeBody({ f: form, vendor: v, csrf: c.get('csrf'), origin: origin(c), error: 'Company name is required.' }) }), 422);
  }
  await saveProfile(c, v.id, s); await saveImages(c, v.id, f);
  return back(c, '/seller/store', 'ok', 'Store updated.');
});

/* ================= onboarding wizard ================= */
app.get('/seller/onboarding', async (c) => {
  const v = vendorOf(c);
  const step = Math.min(3, Math.max(1, intOr(c.req.query('step'), 1)));
  return page(c, 'dashboard', 'Set up your store', onboardingBody({ step, vendor: v, f: storeFormFrom(v), cats: await getCats(c), csrf: c.get('csrf'), origin: origin(c) }));
});
app.post('/seller/onboarding/1', async (c) => {
  const v = vendorOf(c), f = await c.req.formData(), s = readStoreForm(f);
  if (!s.company_name) return back(c, '/seller/onboarding?step=1', 'err', 'Company name is required.');
  await saveProfile(c, v.id, s);
  return c.redirect('/seller/onboarding?step=2', 303);
});
app.post('/seller/onboarding/2', async (c) => {
  await saveImages(c, vendorOf(c).id, await c.req.formData());
  return c.redirect('/seller/onboarding?step=3', 303);
});
app.post('/seller/onboarding/3', async (c) => {
  const v = vendorOf(c), f = await c.req.formData(), p = await parseProduct(c, f);
  if (!p.db) {
    return c.html(sellerPage({ title: 'Set up your store', active: 'dashboard', vendor: v, user: c.get('user'), csrf: c.get('csrf'),
      body: onboardingBody({ step: 3, vendor: v, f: storeFormFrom(v), cats: await getCats(c), csrf: c.get('csrf'), origin: origin(c), error: p.error }) }), 422);
  }
  await createProduct(c, v.id, p.db);
  return c.redirect('/seller?welcome=1', 303);
});

/* ================= approval: resubmit after rejection ================= */
app.post('/seller/resubmit', async (c) => {
  const v = vendorOf(c), db = c.env.DB;
  if ((v.approval_status ?? 'approved') !== 'rejected') return back(c, '/seller', 'err', 'Only a rejected application can be resubmitted.');
  await db.prepare("UPDATE vendors SET approval_status='pending' WHERE id=? AND approval_status='rejected'").bind(v.id).run();
  try {
    const admins = (await db.prepare('SELECT id FROM users WHERE is_super=1').all<{ id: number }>()).results;
    for (const a of admins) {
      await db.prepare('INSERT INTO notifications (user_id, kind, body, link) VALUES (?,?,?,?)')
        .bind(a.id, 'approval', `${v.company_name} edited its application and resubmitted it for review.`, '/admin/main').run();
      later(c, pushLive(c.env, a.id, { kind: 'approval', body: `${v.company_name} edited its application and resubmitted it for review.`, link: '/admin/main' }));
    }
  } catch { /* notifications are best-effort */ }
  return back(c, '/seller', 'ok', 'Thanks! Your business was resubmitted and is under review.');
});

/* ================= analytics ================= */
app.get('/seller/analytics', async (c) => {
  const v = vendorOf(c), db = c.env.DB;
  const range = [7, 30, 90].includes(intOr(c.req.query('range'), 30)) ? intOr(c.req.query('range'), 30) : 30;
  const per = (await db.prepare(`SELECT day, COUNT(*) n, SUM(product_id IS NULL) s, SUM(product_id IS NOT NULL) p FROM page_views WHERE vendor_id=? AND day >= date('now', ?) GROUP BY day`).bind(v.id, `-${range - 1} days`).all<{ day: string; n: number; s: number; p: number }>()).results;
  const map = new Map(per.map((r) => [r.day, r.n]));
  const days: { day: string; n: number }[] = [];
  for (let i = range - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); days.push({ day: d, n: map.get(d) ?? 0 }); }
  const top = (await db.prepare(`SELECT p.id, p.title, COUNT(*) views FROM page_views pv JOIN products p ON p.id=pv.product_id WHERE pv.vendor_id=? AND p.vendor_id=? AND pv.day >= date('now', ?) GROUP BY p.id ORDER BY views DESC LIMIT 10`).bind(v.id, v.id, `-${range - 1} days`).all<{ id: number; title: string; views: number }>()).results;
  return page(c, 'analytics', 'Analytics', analyticsBody({ days, range, total: per.reduce((a, r) => a + r.n, 0), storeViews: per.reduce((a, r) => a + (r.s || 0), 0), productViews: per.reduce((a, r) => a + (r.p || 0), 0), top }), { flash: {} });
});

export default app;
