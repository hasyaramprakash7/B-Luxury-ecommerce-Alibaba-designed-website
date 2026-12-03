import { pushLive } from '../do/notify';
// A4 owns. Buyer flows: cart, checkout (simulated escrow), orders, wishlist, messages (+ WebSocket), RFQ, account, reviews.
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, AppEvent } from '../types';
import { layout } from '../views/layout';
import { requireUser, csrfCheck } from '../lib/session';
import { hashPassword, verifyPassword, randomToken } from '../lib/auth';
import { normalizePhone, NO_PASSWORD } from '../lib/identity';
import { providers } from './signin';
import { biometric } from './auth';
import { html, raw } from '../lib/html';
import type { CartGroup } from '../do/pricing';
import { SHIPPING, shippingCost } from '../views/buyer/shared';
import { cartPage, checkoutPage, addressLine, type AddressRow } from '../views/buyer/cart';
import { ordersPage, orderPage, ORDER_TABS } from '../views/buyer/orders';
import { wishlistPage, inboxPage, chatPage, rfqListPage, rfqNewPage, rfqDetailPage, accountPage } from '../views/buyer/misc';

type C = Context<AppEnv>;
const app = new Hono<AppEnv>();

/* ------------------------------------------------------------------ helpers */
const CART_COOKIE = 'bl_cart';
const HEAD = raw('<link rel="stylesheet" href="/css/buyer.css">');

function page(c: C, title: string, body: unknown, status: 200 | 400 | 403 | 404 = 200) {
  return c.html(layout({ title: title + ' | B Luxury', body: body as any, user: c.var.user, csrf: c.var.csrf, chrome: 'market', head: HEAD, scripts: ['/js/buyer.js'] }), status);
}
const notFound = (c: C, what = 'Page') => page(c, 'Not found', html`<div class="container b-page"><h1>${what} not found</h1><p><a href="/">Back to B Luxury</a></p></div>`, 404);

const wantsJson = (c: C) => (c.req.header('accept') || '').includes('application/json') || c.req.header('x-requested-with') === 'fetch';

/** Open-redirect-safe local path. */
function safePath(p: unknown, fallback: string): string {
  return typeof p === 'string' && /^\/(?![\/\\])/.test(p) && p.length < 300 ? p : fallback;
}
function refererPath(c: C, fallback: string): string {
  const r = c.req.header('referer');
  if (!r) return fallback;
  try { const u = new URL(r); return u.host === new URL(c.req.url).host ? u.pathname + u.search : fallback; } catch { return fallback; }
}
const withMsg = (path: string, key: 'msg' | 'err', text: string) => path + (path.includes('?') ? '&' : '?') + key + '=' + encodeURIComponent(text);

type Form = Record<string, string | File | (string | File)[]>;
const form = async (c: C): Promise<Record<string, string>> => {
  const raw = (await c.req.parseBody()) as Form;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v;
  return out;
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function int(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'string' || !/^-?\d{1,12}$/.test(v.trim())) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}
function cents(v: unknown): number | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const m = /^\$?(\d{1,9})(?:\.(\d{1,2}))?$/.exec(v.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0) : null;
}

async function emit(c: C, ev: AppEvent) { try { await c.env.EVENTS.send(ev); } catch { /* queue optional */ } }
async function notify(c: C, userId: number, kind: string, body: string, link: string) {
  const live = pushLive(c.env, userId, { kind, body, link });
  try { c.executionCtx.waitUntil(live); } catch { await live; }
  try { await c.env.DB.prepare('INSERT INTO notifications (user_id, kind, body, link) VALUES (?, ?, ?, ?)').bind(userId, kind, body, link).run(); } catch { /* non-fatal */ }
}

/** CSRF for state-changing routes. Anonymous cart actions have no session token, so they are exempt (harmless + origin-checked by A1). */
const softCsrf: MiddlewareHandler<AppEnv> = async (c, next) => (c.var.user ? csrfCheck(c, next) : next());

/* ------------------------------------------------------------ guest orders */
// Guests can buy without an account. Their orders belong to a hidden 'guest' user and carry a random
// guest_token kept in this browser's HttpOnly cookie, so only this browser can see them. They move into a
// real account only when the same phone number is verified through WhatsApp sign-in.
const GUEST_COOKIE = 'bl_guest_orders';
const guestToken = (c: C): string => { const t = getCookie(c, GUEST_COOKIE) ?? ''; return /^[\w-]{30,64}$/.test(t) ? t : ''; };
/** Signed in, or a guest with orders in this browser; otherwise to sign-in. */
const userOrGuest: MiddlewareHandler<AppEnv> = async (c, next) => (c.var.user || guestToken(c) ? next() : requireUser(c, next));
/** "buyer_id = ?" for accounts, "guest_token = ?" for guests. */
const owner = (c: C): { sql: string; v: number | string } => (c.var.user ? { sql: 'o.buyer_id = ?', v: c.var.user.id } : { sql: 'o.guest_token = ?', v: guestToken(c) });
const guestNote = (c: C, waOn: boolean) => c.var.user ? '' : html`<div class="container"><div class="alert b-guest-save" role="note">
  <b>Save your orders and get live alerts.</b> ${waOn ? html`<a class="btn btn-primary btn-sm" href="/login?wa=1&amp;next=${encodeURIComponent(c.req.path)}">Continue with WhatsApp</a> Use the same mobile number as on your order and your orders move into your account.` : html`<a class="btn btn-primary btn-sm" href="/signup?next=${encodeURIComponent(c.req.path)}">Create an account</a>`}
</div></div>`;

/* --------------------------------------------------------------------- cart */
function cartStub(c: C, name: string) { return c.env.CART.get(c.env.CART.idFromName(name)); }
async function call<T = any>(stub: DurableObjectStub, path: string, body?: unknown): Promise<T> {
  const r = await stub.fetch('https://do' + path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return (await r.json()) as T;
}
/** Resolve the current cart DO; merges an anonymous cookie cart into the user's cart once signed in. */
async function getCart(c: C, create = false): Promise<DurableObjectStub | null> {
  const user = c.var.user;
  const anon = getCookie(c, CART_COOKIE);
  if (user) {
    const stub = cartStub(c, 'u' + user.id);
    if (anon && /^[\w-]{16,64}$/.test(anon)) {
      const a = cartStub(c, 'a' + anon);
      const { lines } = await call<{ lines: any[] }>(a, '/lines');
      if (lines.length) { await call(stub, '/merge', { lines }); await call(a, '/clear', {}); }
      deleteCookie(c, CART_COOKIE, { path: '/' });
    }
    return stub;
  }
  let id = anon && /^[\w-]{16,64}$/.test(anon) ? anon : '';
  if (!id) {
    if (!create) return null;
    id = randomToken(24);
    setCookie(c, CART_COOKIE, id, { path: '/', httpOnly: true, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: 60 * 60 * 24 * 30 });
  }
  return cartStub(c, 'a' + id);
}
async function pricedGroups(stub: DurableObjectStub | null): Promise<CartGroup[]> {
  return stub ? (await call<{ groups: CartGroup[] }>(stub, '/priced')).groups : [];
}

/** A vendor app (/<store>/x/...) passes ?shop=<slug> so lists only show that store's data. */
const shopOf = (c: C) => (/^[a-z0-9][a-z0-9-]{0,60}$/.test(c.req.query('shop') ?? '') ? c.req.query('shop')! : '');

/** Where to return after a cart action: the vendor's own cart when the shopper came from one (/<store>/cart). */
function cartBack(c: C): string {
  const r = refererPath(c, '/cart');
  const m = /^(\/[a-z0-9][a-z0-9-]*\/cart)(?:[?#]|$)/.exec(r);
  return m ? m[1] : '/cart';
}
/** Priced cart groups for the current visitor (used by the vendor storefront cart). */
export async function cartGroupsFor(c: C): Promise<CartGroup[]> { return pricedGroups(await getCart(c)); }

app.get('/cart', async (c) => {
  const groups = await pricedGroups(await getCart(c));
  const msg = c.req.query('msg');
  return page(c, 'Shopping cart', html`${msg ? html`<div class="container"><div class="alert alert-ok" role="status" data-flash="ok">${msg}</div></div>` : ''}${cartPage(groups, c.var.csrf)}`);
});

app.get('/api/cart/count', async (c) => {
  const stub = await getCart(c);
  const shop = shopOf(c);
  if (shop) {
    // vendor app: only this store's lines count
    const g = (await pricedGroups(stub)).find((x) => x.vendor.slug === shop);
    return c.json({ count: g ? g.units : 0, lines: g ? g.items.length : 0 });
  }
  return c.json(stub ? await call(stub, '/count') : { count: 0, lines: 0 });
});

app.post('/api/cart/merge', requireUser, csrfCheck, async (c) => {
  const stub = await getCart(c);
  return c.json({ ok: true, ...(stub ? await call(stub, '/count') : { count: 0 }) });
});

app.post('/cart/add', softCsrf, async (c) => {
  const f = await form(c);
  const pid = int(f.product_id, 1, 1e12);
  const back = safePath(f.redirect, '/cart');
  const fail = (m: string) => (wantsJson(c) ? c.json({ ok: false, error: m }, 400) : c.redirect(withMsg(refererPath(c, '/cart'), 'err', m), 303));
  if (!pid) return fail('Invalid product.');
  const p = await c.env.DB.prepare(`SELECT p.id, p.moq, p.stock FROM products p JOIN vendors v ON v.id = p.vendor_id WHERE p.id = ? AND p.status = 'active' AND v.status='active' AND v.approval_status='approved'`).bind(pid).first<{ id: number; moq: number; stock: number }>();
  if (!p) return fail('This product is not available.');
  let qty = int(f.qty ?? '1', 1, 1_000_000) ?? p.moq;
  if (qty < p.moq) qty = p.moq;
  // keep only variants that really exist on the product
  let wanted: Record<string, unknown> = {};
  try { const j = JSON.parse(f.variants || '{}'); if (j && typeof j === 'object' && !Array.isArray(j)) wanted = j; } catch { /* ignore */ }
  const variants: Record<string, string> = {};
  if (Object.keys(wanted).length) {
    const defs = (await c.env.DB.prepare('SELECT name, options FROM product_variants WHERE product_id = ?').bind(pid).all<{ name: string; options: string }>()).results;
    for (const d of defs) {
      let opts: string[] = []; try { opts = JSON.parse(d.options); } catch { /* ignore */ }
      const v = wanted[d.name];
      if (typeof v === 'string' && opts.includes(v)) variants[d.name] = v;
    }
  }
  const stub = (await getCart(c, true))!;
  await call(stub, '/add', { product_id: pid, qty, variants });
  if (wantsJson(c)) return c.json({ ok: true, ...(await call(stub, '/count')) });
  return c.redirect(withMsg(back, 'msg', 'Added to cart.'), 303);
});

app.post('/cart/update', softCsrf, async (c) => {
  const f = await form(c);
  const stub = await getCart(c);
  const key = text(f.key, 300);
  if (!stub || !key) return wantsJson(c) ? c.json({ ok: false }, 400) : c.redirect(cartBack(c), 303);
  const { lines } = await call<{ lines: { key: string; qty: number }[] }>(stub, '/lines');
  const cur = lines.find((l) => l.key === key);
  if (cur) {
    let qty = f.delta !== undefined ? cur.qty + (int(f.delta, -1000, 1000) ?? 0) : int(f.qty, 0, 1_000_000);
    if (qty == null) qty = cur.qty;
    await call(stub, '/set', { key, qty: Math.max(0, Math.min(1_000_000, qty)) });
  }
  const groups = await pricedGroups(stub);
  if (wantsJson(c)) {
    let item: any = null, group: any = null;
    for (const g of groups) { const it = g.items.find((i) => i.key === key); if (it) { item = it; group = g; } }
    const count = (await call<{ count: number }>(stub, '/count')).count;
    return c.json({
      ok: true, count, removed: !item,
      item: item && { key, qty: item.qty, unit_price: item.unit_price, line_total: item.line_total, issues: item.issues, tiers: item.tiers },
      group: group && { vendor_id: group.vendor.id, subtotal: group.subtotal, units: group.units, ok: group.ok },
    });
  }
  return c.redirect(cartBack(c), 303);
});

app.post('/cart/remove', softCsrf, async (c) => {
  const f = await form(c);
  const stub = await getCart(c);
  if (stub) await call(stub, '/remove', { key: text(f.key, 300) });
  if (wantsJson(c)) return c.json({ ok: true });
  return c.redirect(cartBack(c), 303);
});

app.post('/cart/clear', softCsrf, async (c) => {
  const f = await form(c);
  const stub = await getCart(c);
  if (stub) {
    const vid = int(f.vendor_id, 1, 1e12);
    if (vid) {
      const g = (await pricedGroups(stub)).find((x) => x.vendor.id === vid);
      if (g) await call(stub, '/clear', { product_ids: g.items.map((i) => i.product_id) });
    } else await call(stub, '/clear', {});
  }
  return c.redirect(cartBack(c), 303);
});

/* ----------------------------------------------------------------- checkout */
function parseAddress(f: Record<string, string>, prefix = ''): { ok: true; v: Omit<AddressRow, 'id' | 'is_default'> } | { ok: false; error: string } {
  const g = (k: string, max: number) => text(f[prefix + k], max);
  const v = { full_name: g('full_name', 100), phone: g('phone', 30), line1: g('line1', 200), line2: g('line2', 200), city: g('city', 100), state: g('state', 100), postal: g('postal', 20), country: g('country', 80) };
  if (!v.full_name || !v.line1 || !v.city || !v.postal || !v.country) return { ok: false, error: 'Please fill in name, address line 1, city, postal code and country.' };
  if (!/^[+0-9()\-\s.]{6,30}$/.test(v.phone)) return { ok: false, error: 'Please enter a valid phone number.' };
  return { ok: true, v };
}
const userAddresses = async (c: C, uid: number) =>
  (await c.env.DB.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC').bind(uid).all<AddressRow>()).results;
async function userCountry(c: C, uid: number) {
  return (await c.env.DB.prepare('SELECT country FROM users WHERE id = ?').bind(uid).first<{ country: string | null }>())?.country ?? '';
}
const invStub = (c: C, pid: number) => c.env.INVENTORY.get(c.env.INVENTORY.idFromName('p' + pid));

app.get('/checkout', async (c) => {
  const user = c.var.user;
  const vid = int(c.req.query('vendor'), 1, 1e12);
  const groups = await pricedGroups(await getCart(c));
  const g = groups.find((x) => x.vendor.id === vid) ?? (groups.length === 1 && !vid ? groups[0] : undefined);
  if (!g) return c.redirect(withMsg('/cart', 'msg', 'Choose a supplier to check out with.'), 303);
  if (!user) return page(c, 'Checkout', checkoutPage(g, [], c.var.csrf, '', c.req.query('err'), undefined, { guest: true, next: c.req.path + '?vendor=' + g.vendor.id }));
  return page(c, 'Checkout', checkoutPage(g, await userAddresses(c, user.id), c.var.csrf, await userCountry(c, user.id), c.req.query('err')));
});

/** The hidden guest user for this browser's guest token (created on the first guest order). */
async function guestUser(c: C, token: string): Promise<number | null> {
  const db = c.env.DB;
  const had = await db.prepare(`SELECT o.buyer_id FROM orders o JOIN users u ON u.id = o.buyer_id WHERE o.guest_token = ? AND u.status = 'guest' LIMIT 1`).bind(token).first<{ buyer_id: number }>();
  if (had) return had.buyer_id;
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const id = randomToken(12).toLowerCase().replace(/[^a-z0-9]/g, '');
  const r = await db.prepare(`INSERT INTO users (email, username, password_hash, salt, role, status, full_name) VALUES (?, ?, ?, ?, 'buyer', 'guest', 'Guest') RETURNING id`)
    .bind(`guest-${id}@guest.invalid`, `guest_${id}`, NO_PASSWORD, salt).first<{ id: number }>();
  return r?.id ?? null;
}

app.post('/checkout', softCsrf, async (c) => {
  const user = c.var.user;
  const f = await form(c);
  const vid = int(f.vendor_id, 1, 1e12);
  const stub = await getCart(c);
  const g = (await pricedGroups(stub)).find((x) => x.vendor.id === vid);
  if (!g || !stub) return c.redirect(withMsg('/cart', 'msg', 'Your cart changed. Please review it.'), 303);
  const addrs = user ? await userAddresses(c, user.id) : [];
  const rerender = async (error: string) => page(c, 'Checkout', user
    ? checkoutPage(g, addrs, c.var.csrf, await userCountry(c, user.id), error, { address: f.address_id, method: f.shipping_method })
    : checkoutPage(g, [], c.var.csrf, '', error, { address: 'new', method: f.shipping_method }, { guest: true, next: '/checkout?vendor=' + g.vendor.id }), 400);
  if (!user) f.address_id = 'new';

  if (!g.ok) return rerender('Some items need attention (minimum order or stock). Please update your cart.');
  const method = f.shipping_method;
  if (!SHIPPING[method]) return rerender('Please choose a shipping method.');

  let addr: Omit<AddressRow, 'id' | 'is_default'>;
  if (f.address_id === 'new') {
    const pa = parseAddress(f, 'a_');
    if (!pa.ok) return rerender(pa.error);
    addr = pa.v;
    if (user && f.a_save === '1') {
      await c.env.DB.prepare('INSERT INTO addresses (user_id, full_name, phone, line1, line2, city, state, postal, country, is_default) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(user.id, addr.full_name, addr.phone, addr.line1, addr.line2, addr.city, addr.state, addr.postal, addr.country, addrs.length ? 0 : 1).run();
    }
  } else {
    const aid = int(f.address_id, 1, 1e12);
    const a = addrs.find((x) => x.id === aid);
    if (!a) return rerender('Please select a shipping address.');
    addr = { full_name: a.full_name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, postal: a.postal, country: a.country };
  }

  const shipping = shippingCost(method, g.units);
  const total = g.subtotal + shipping;
  const db = c.env.DB;
  // guests: phone in E.164 (used later to move the order into a WhatsApp-verified account)
  let buyerId = user?.id ?? 0, gToken: string | null = null, gPhone: string | null = null;
  if (!user) {
    gPhone = normalizePhone(addr.phone ?? '', addr.country ?? '');
    if (!gPhone) return rerender('Please enter your mobile number with country code (for example +91 98765 43210).');
    gToken = guestToken(c) || randomToken(32);
    const gid = await guestUser(c, gToken);
    if (!gid) return rerender('Could not start a guest order. Please try again.');
    buyerId = gid;
  }
  const order = await db.prepare(`INSERT INTO orders (buyer_id, vendor_id, status, payment_status, subtotal, shipping, total, shipping_address, shipping_method, note, guest_token, guest_phone)
      VALUES (?, ?, 'pending', 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(buyerId, g.vendor.id, g.subtotal, shipping, total, JSON.stringify(addr), method, text(f.note, 1000) || null, gToken, gPhone).first<{ id: number }>();
  if (gToken) setCookie(c, GUEST_COOKIE, gToken, { path: '/', httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', maxAge: 60 * 60 * 24 * 90 });
  if (!order) return rerender('Could not create the order. Please try again.');
  const oid = order.id;
  await db.batch([
    ...g.items.map((it) => db.prepare('INSERT INTO order_items (order_id, product_id, title, image_key, variant, qty, unit_price) VALUES (?,?,?,?,?,?,?)')
      .bind(oid, it.product_id, it.title, it.image_key, JSON.stringify(it.variants), it.qty, it.unit_price)),
    db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'pending', 'Order placed')").bind(oid),
  ]);

  // Reserve stock atomically per product (sum variants of the same product).
  const perProduct = new Map<number, number>();
  for (const it of g.items) perProduct.set(it.product_id, (perProduct.get(it.product_id) ?? 0) + it.qty);
  const reserved: number[] = [];
  let failure = '';
  for (const [pid, qty] of perProduct) {
    let res: { ok: boolean; available?: number } = { ok: false };
    try { res = await call(invStub(c, pid), '/reserve', { product_id: pid, qty, ref: 'order-' + oid }); } catch { /* treat as failure */ }
    if (res.ok) reserved.push(pid);
    else { failure = `Not enough stock for "${g.items.find((i) => i.product_id === pid)?.title}"${res.available != null ? ` (only ${res.available} available)` : ''}.`; break; }
  }
  if (failure) {
    for (const pid of reserved) { try { await call(invStub(c, pid), '/release', { ref: 'order-' + oid }); } catch { /* best effort */ } }
    await db.prepare('DELETE FROM orders WHERE id = ?').bind(oid).run();
    return rerender(failure);
  }
  for (const pid of perProduct.keys()) { try { await call(invStub(c, pid), '/commit', { ref: 'order-' + oid }); } catch { /* ok */ } }

  // Simulated payment: funds go into Trade Assurance escrow.
  await db.batch([
    db.prepare("UPDATE orders SET status = 'paid', payment_status = 'escrow', updated_at = datetime('now') WHERE id = ?").bind(oid),
    db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'paid', 'Payment secured in Trade Assurance escrow (simulated)')").bind(oid),
  ]);
  await call(stub, '/clear', { product_ids: [...perProduct.keys()] });
  const vu = await db.prepare('SELECT user_id FROM vendors WHERE id = ?').bind(g.vendor.id).first<{ user_id: number }>();
  if (vu) await notify(c, vu.user_id, 'order', `New paid order #${oid} (${g.units} units)`, `/seller/orders`);
  if (user) await notify(c, user.id, 'order', `Order #${oid} placed. Payment is held in escrow.`, `/orders/${oid}`);
  await emit(c, { type: 'order.created', orderId: oid });
  return c.redirect(withMsg(`/orders/${oid}`, 'msg', 'Order placed. Your payment is held securely in escrow.'), 303);
});

/* ------------------------------------------------------------------- orders */
app.get('/orders', userOrGuest, async (c) => {
  const own = owner(c);
  const tab = ORDER_TABS.find((t) => t[0] === c.req.query('tab'))?.[0] ?? 'all';
  const statuses = ORDER_TABS.find((t) => t[0] === tab)![2];
  const db = c.env.DB;
  // a vendor app (/<store>/x/orders) passes ?shop=<slug> so the shopper only sees that store's orders
  const shop = /^[a-z0-9][a-z0-9-]{0,60}$/.test(c.req.query('shop') ?? '') ? c.req.query('shop')! : '';
  const where = (statuses ? `AND o.status IN (${statuses.map(() => '?').join(',')})` : '') + (shop ? ' AND v.slug = ?' : '');
  const rows = (await db.prepare(`SELECT o.*, v.slug AS vendor_slug, v.company_name FROM orders o JOIN vendors v ON v.id = o.vendor_id
      WHERE ${own.sql} ${where} ORDER BY o.id DESC LIMIT 100`).bind(own.v, ...(statuses ?? []), ...(shop ? [shop] : [])).all<any>()).results;
  if (rows.length) {
    const ids = rows.map((r) => r.id);
    const items = (await db.prepare(`SELECT order_id, title, image_key FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<any>()).results;
    for (const r of rows) r.items = items.filter((i) => i.order_id === r.id);
  }
  const cnt = (await db.prepare(`SELECT o.status AS status, COUNT(*) AS n FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE ${own.sql} ${shop ? 'AND v.slug = ?' : ''} GROUP BY o.status`).bind(own.v, ...(shop ? [shop] : [])).all<{ status: string; n: number }>()).results;
  const counts: Record<string, number> = {};
  for (const [k, , st] of ORDER_TABS) counts[k] = cnt.filter((x) => !st || st.includes(x.status)).reduce((a, b) => a + b.n, 0);
  return page(c, 'My orders', html`${guestNote(c, !!c.env.WHATSAPP_LOGIN_NUMBER)}${ordersPage(rows, tab, counts, c.req.query('msg'))}`);
});

async function loadOrder(c: C, id: number) {
  const own = owner(c);
  if (!own.v) return null;
  return c.env.DB.prepare(`SELECT o.*, v.slug AS vendor_slug, v.company_name, v.user_id AS vendor_user FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE o.id = ? AND ${own.sql}`)
    .bind(id, own.v).first<any>();
}

app.get('/orders/:id{[0-9]+}', userOrGuest, async (c) => {
  const id = Number(c.req.param('id'));
  const o = await loadOrder(c, id);
  if (!o) return notFound(c, 'Order');
  const db = c.env.DB;
  const items = (await db.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(id).all<any>()).results;
  const events = (await db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id').bind(id).all<any>()).results;
  const rv = c.var.user ? (await db.prepare('SELECT product_id FROM reviews WHERE user_id = ?').bind(c.var.user.id).all<{ product_id: number }>()).results : [];
  return page(c, 'Order #' + id, html`${guestNote(c, !!c.env.WHATSAPP_LOGIN_NUMBER)}${orderPage(o, items, events, new Set(rv.map((r) => r.product_id)), c.var.csrf, c.req.query('msg'), c.req.query('err'))}`);
});

app.post('/orders/:id{[0-9]+}/confirm', userOrGuest, softCsrf, async (c) => {
  const id = Number(c.req.param('id'));
  const o = await loadOrder(c, id);
  if (!o) return notFound(c, 'Order');
  const res = await c.env.DB.prepare(`UPDATE orders SET status = 'completed', payment_status = 'released', updated_at = datetime('now')
      WHERE id = ? AND buyer_id = ? AND payment_status = 'escrow' AND status IN ('shipped','delivered')`).bind(id, o.buyer_id).run();
  if (!res.meta.changes) return c.redirect(withMsg(`/orders/${id}`, 'err', 'This order cannot be confirmed yet.'), 303);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'completed', 'Buyer confirmed receipt. Escrow released to supplier.')").bind(id),
    c.env.DB.prepare('UPDATE products SET sold_count = sold_count + COALESCE((SELECT SUM(qty) FROM order_items WHERE order_id = ? AND product_id = products.id), 0) WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ?)').bind(id, id),
  ]);
  await notify(c, o.vendor_user, 'order', `Order #${id} completed. Escrow released.`, '/seller/orders');
  await emit(c, { type: 'order.status', orderId: id, status: 'completed' });
  return c.redirect(withMsg(`/orders/${id}`, 'msg', 'Thank you! Payment released to the supplier. You can now leave a review.'), 303);
});

app.post('/orders/:id{[0-9]+}/refund', userOrGuest, softCsrf, async (c) => {
  const id = Number(c.req.param('id'));
  const o = await loadOrder(c, id);
  if (!o) return notFound(c, 'Order');
  const f = await form(c);
  const reason = text(f.reason, 1000);
  if (!reason) return c.redirect(withMsg(`/orders/${id}`, 'err', 'Please describe the reason.'), 303);
  const db = c.env.DB;
  if (o.status === 'paid' && o.payment_status === 'escrow') {
    // not yet processed by the supplier: instant refund, return stock
    const res = await db.prepare(`UPDATE orders SET status = 'refunded', payment_status = 'refunded', updated_at = datetime('now') WHERE id = ? AND status = 'paid' AND payment_status = 'escrow'`).bind(id).run();
    if (res.meta.changes) {
      await db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'refunded', ?)").bind(id, 'Refunded to buyer: ' + reason).run();
      const pids = (await db.prepare('SELECT DISTINCT product_id FROM order_items WHERE order_id = ?').bind(id).all<{ product_id: number }>()).results;
      for (const { product_id } of pids) { try { await call(invStub(c, product_id), '/release', { ref: 'order-' + id }); } catch { /* best effort */ } }
      await notify(c, o.vendor_user, 'order', `Order #${id} was refunded before processing.`, '/seller/orders');
      await emit(c, { type: 'order.status', orderId: id, status: 'refunded' });
      return c.redirect(withMsg(`/orders/${id}`, 'msg', 'Your order was refunded.'), 303);
    }
  } else if (o.payment_status === 'escrow' && ['processing', 'shipped', 'delivered'].includes(o.status)) {
    const dup = await db.prepare("SELECT 1 FROM order_events WHERE order_id = ? AND status = 'refund_requested'").bind(id).first();
    if (!dup) {
      await db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, 'refund_requested', ?)").bind(id, reason).run();
      await notify(c, o.vendor_user, 'order', `Refund requested on order #${id}`, '/seller/orders');
    }
    return c.redirect(withMsg(`/orders/${id}`, 'msg', 'Refund request sent to the supplier.'), 303);
  }
  return c.redirect(withMsg(`/orders/${id}`, 'err', 'A refund cannot be requested for this order.'), 303);
});

/* ------------------------------------------------------------------ reviews */
app.post('/reviews', requireUser, csrfCheck, async (c) => {
  const user = c.var.user!;
  const f = await form(c);
  const oid = int(f.order_id, 1, 1e12), pid = int(f.product_id, 1, 1e12), rating = int(f.rating, 1, 5);
  if (!oid || !pid || !rating) return c.redirect('/orders', 303);
  const back = `/orders/${oid}`;
  const db = c.env.DB;
  const ok = await db.prepare(`SELECT o.vendor_id FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.id = ? AND o.buyer_id = ? AND o.status = 'completed' AND i.product_id = ? LIMIT 1`).bind(oid, user.id, pid).first<{ vendor_id: number }>();
  if (!ok) return c.redirect(withMsg(back, 'err', 'Only verified buyers of completed orders can leave a review.'), 303);
  try {
    await db.prepare('INSERT INTO reviews (product_id, vendor_id, user_id, rating, body) VALUES (?,?,?,?,?)').bind(pid, ok.vendor_id, user.id, rating, text(f.body, 2000) || null).run();
  } catch { return c.redirect(withMsg(back, 'err', 'You have already reviewed this product.'), 303); }
  await db.batch([
    db.prepare('UPDATE products SET rating = (SELECT ROUND(AVG(rating), 2) FROM reviews WHERE product_id = ?1), rating_count = (SELECT COUNT(*) FROM reviews WHERE product_id = ?1) WHERE id = ?1').bind(pid),
    db.prepare('UPDATE vendors SET rating = (SELECT ROUND(AVG(rating), 2) FROM reviews WHERE vendor_id = ?1), rating_count = (SELECT COUNT(*) FROM reviews WHERE vendor_id = ?1) WHERE id = ?1').bind(ok.vendor_id),
  ]);
  return c.redirect(withMsg(back, 'msg', 'Thanks for your review!'), 303);
});

/* ----------------------------------------------------------------- wishlist */
app.get('/wishlist', requireUser, async (c) => {
  const rows = (await c.env.DB.prepare(`SELECT p.id, p.title, p.base_price, p.moq, p.unit, v.slug AS vendor_slug, v.company_name,
      (SELECT r2_key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
      FROM wishlist w JOIN products p ON p.id = w.product_id JOIN vendors v ON v.id = p.vendor_id
      WHERE w.user_id = ?1 AND p.status = 'active' AND (?2 = '' OR v.slug = ?2) ORDER BY w.created_at DESC`).bind(c.var.user!.id, shopOf(c)).all<any>()).results;
  return page(c, 'Wishlist', wishlistPage(rows, c.var.csrf, c.req.query('msg')));
});

app.post('/wishlist/toggle', requireUser, csrfCheck, async (c) => {
  const user = c.var.user!;
  const f = await form(c);
  const pid = int(f.product_id, 1, 1e12);
  if (!pid) return wantsJson(c) ? c.json({ ok: false }, 400) : c.redirect('/wishlist', 303);
  const exists = await c.env.DB.prepare('SELECT 1 FROM wishlist WHERE user_id = ? AND product_id = ?').bind(user.id, pid).first();
  let wished = false;
  if (exists) await c.env.DB.prepare('DELETE FROM wishlist WHERE user_id = ? AND product_id = ?').bind(user.id, pid).run();
  else {
    const p = await c.env.DB.prepare("SELECT 1 FROM products WHERE id = ? AND status = 'active'").bind(pid).first();
    if (p) { await c.env.DB.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)').bind(user.id, pid).run(); wished = true; }
  }
  if (wantsJson(c)) return c.json({ ok: true, wished });
  return c.redirect(safePath(f.redirect, refererPath(c, '/wishlist')), 303);
});

/* ----------------------------------------------------------------- messages */
async function ensureConversation(c: C, vendorId: number, productId: number | null, subject: string): Promise<{ id: number } | { error: string }> {
  const user = c.var.user!;
  const db = c.env.DB;
  const v = await db.prepare("SELECT id, user_id, company_name FROM vendors WHERE id = ? AND status = 'active' AND approval_status = 'approved'").bind(vendorId).first<{ id: number; user_id: number; company_name: string }>();
  if (!v) return { error: 'Supplier not found.' };
  if (v.user_id === user.id) return { error: 'You cannot message your own store.' };
  let pid: number | null = null;
  let subj = subject;
  if (productId) {
    const p = await db.prepare('SELECT id, title FROM products WHERE id = ? AND vendor_id = ?').bind(productId, vendorId).first<{ id: number; title: string }>();
    if (p) { pid = p.id; subj = subj || p.title; }
  }
  const ex = await db.prepare('SELECT id FROM conversations WHERE buyer_id = ? AND vendor_id = ? AND product_id IS ?').bind(user.id, vendorId, pid).first<{ id: number }>();
  if (ex) return ex;
  const row = await db.prepare('INSERT INTO conversations (buyer_id, vendor_id, product_id, subject) VALUES (?,?,?,?) RETURNING id').bind(user.id, vendorId, pid, subj.slice(0, 150) || null).first<{ id: number }>();
  return row ?? { error: 'Could not start the conversation.' };
}
async function postMessage(c: C, convId: number, body: string, inquiry = 0) {
  const user = c.var.user!;
  const db = c.env.DB;
  const row = await db.prepare('INSERT INTO messages (conversation_id, sender_id, body, is_inquiry) VALUES (?,?,?,?) RETURNING id, created_at').bind(convId, user.id, body, inquiry).first<{ id: number; created_at: string }>();
  await db.prepare("UPDATE conversations SET last_message_at = datetime('now') WHERE id = ?").bind(convId).run();
  const cv = await db.prepare('SELECT c.buyer_id, v.user_id AS vendor_user FROM conversations c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?').bind(convId).first<{ buyer_id: number; vendor_user: number }>();
  if (cv) {
    const other = user.id === cv.buyer_id ? cv.vendor_user : cv.buyer_id;
    const link = `/messages/${convId}`;
    const dup = await db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND link = ? AND read = 0').bind(other, link).first();
    if (!dup) await notify(c, other, 'message', `New message from ${user.full_name || user.username}`, link);
  }
  try {
    await c.env.CHAT.get(c.env.CHAT.idFromName('conv' + convId)).fetch('https://do/broadcast', {
      method: 'POST', body: JSON.stringify({ id: row?.id, sender_id: user.id, name: user.full_name || user.username, body, created_at: row?.created_at, is_inquiry: inquiry }),
    });
  } catch { /* no live listeners */ }
  await emit(c, { type: 'message.new', conversationId: convId, senderId: user.id });
}

app.get('/messages/start', requireUser, async (c) => {
  const vid = int(c.req.query('vendor'), 1, 1e12);
  if (!vid) return notFound(c, 'Supplier');
  const r = await ensureConversation(c, vid, int(c.req.query('product'), 1, 1e12), '');
  if ('error' in r) return page(c, 'Messages', html`<div class="container b-page"><div class="alert alert-err">${r.error}</div><a href="/messages">Back to messages</a></div>`, 400);
  return c.redirect(`/messages/${r.id}`, 302);
});

app.post('/messages/start', requireUser, csrfCheck, async (c) => {
  const f = await form(c);
  const vid = int(f.vendor_id, 1, 1e12);
  const body = text(f.body, 2000);
  const back = refererPath(c, '/messages');
  if (!vid || !body) return c.redirect(withMsg(back, 'err', 'Please write a message.'), 303);
  const r = await ensureConversation(c, vid, int(f.product_id, 1, 1e12), text(f.subject, 150));
  if ('error' in r) return c.redirect(withMsg(back, 'err', r.error), 303);
  await postMessage(c, r.id, body, 1);
  return c.redirect(withMsg(`/messages/${r.id}`, 'msg', 'Your inquiry was sent.'), 303);
});

async function loadConv(c: C, id: number) {
  const u = c.var.user!;
  return c.env.DB.prepare(`SELECT c.*, v.company_name, v.user_id AS vendor_user, bu.full_name AS buyer_name, bu.username AS buyer_username, p.title AS product_title
      FROM conversations c JOIN vendors v ON v.id = c.vendor_id JOIN users bu ON bu.id = c.buyer_id LEFT JOIN products p ON p.id = c.product_id
      WHERE c.id = ? AND (c.buyer_id = ? OR v.user_id = ?)`).bind(id, u.id, u.id).first<any>();
}

app.get('/messages', requireUser, async (c) => {
  const u = c.var.user!;
  const rows = (await c.env.DB.prepare(`SELECT c.id, c.subject, c.last_message_at, v.company_name, v.logo_key AS image_key, v.user_id AS vendor_user,
      COALESCE(bu.full_name, bu.username) AS buyer_name,
      (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body
      FROM conversations c JOIN vendors v ON v.id = c.vendor_id JOIN users bu ON bu.id = c.buyer_id
      WHERE (c.buyer_id = ?1 OR v.user_id = ?1) AND (?2 = '' OR v.slug = ?2) ORDER BY c.last_message_at DESC, c.id DESC LIMIT 100`).bind(u.id, shopOf(c)).all<any>()).results;
  for (const r of rows) r.other_name = r.vendor_user === u.id ? r.buyer_name : r.company_name;
  return page(c, 'Messages', inboxPage(rows, c.req.query('msg')));
});

app.get('/messages/:id{[0-9]+}', requireUser, async (c) => {
  const u = c.var.user!;
  const conv = await loadConv(c, Number(c.req.param('id')));
  if (!conv) return notFound(c, 'Conversation');
  const msgs = (await c.env.DB.prepare(`SELECT * FROM (SELECT m.id, m.sender_id, COALESCE(x.full_name, x.username) AS name, m.body, m.created_at
      FROM messages m JOIN users x ON x.id = m.sender_id WHERE m.conversation_id = ? ORDER BY m.id DESC LIMIT 100) ORDER BY id`).bind(conv.id).all<any>()).results;
  const other = conv.vendor_user === u.id ? (conv.buyer_name || conv.buyer_username) : conv.company_name;
  await c.env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND link = ?').bind(u.id, `/messages/${conv.id}`).run();
  return page(c, 'Chat with ' + other, chatPage(conv, msgs, { id: u.id, name: u.full_name || u.username }, c.var.csrf, other, c.req.query('msg'), c.req.query('err')));
});

app.post('/messages/:id{[0-9]+}/send', requireUser, csrfCheck, async (c) => {
  const conv = await loadConv(c, Number(c.req.param('id')));
  if (!conv) return wantsJson(c) ? c.json({ ok: false }, 404) : notFound(c, 'Conversation');
  const body = text((await form(c)).body, 2000);
  if (!body) return wantsJson(c) ? c.json({ ok: false, error: 'empty' }, 400) : c.redirect(`/messages/${conv.id}`, 303);
  await postMessage(c, conv.id, body);
  return wantsJson(c) ? c.json({ ok: true }) : c.redirect(`/messages/${conv.id}`, 303);
});

/* Web Push: devices subscribe so alerts arrive even when the app is closed (src/lib/pushsend.ts). */
app.get('/api/push/key', (c) => c.json({ key: c.env.VAPID_PUBLIC_KEY || null }, 200, { 'Cache-Control': 'public, max-age=3600' }));
app.post('/api/push/subscribe', requireUser, csrfCheck, async (c) => {
  let b: any; try { b = await c.req.json(); } catch { return c.json({ error: 'Invalid JSON' }, 400); }
  const endpoint = String(b?.endpoint ?? ''), p256dh = String(b?.keys?.p256dh ?? ''), auth = String(b?.keys?.auth ?? '');
  const scope = /^\/([a-z0-9][a-z0-9-]{0,60}\/|seller|admin)?$/.test(String(b?.scope ?? '/')) ? String(b.scope || '/') : '/';
  const appName = String(b?.app ?? '').replace(/[<>]/g, '').slice(0, 60) || null;
  let okUrl = false; try { okUrl = new URL(endpoint).protocol === 'https:'; } catch { /* bad */ }
  if (!okUrl || endpoint.length > 1000 || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,30}$/.test(auth)) return c.json({ error: 'Invalid subscription' }, 400);
  await c.env.DB.prepare(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, scope, app_name) VALUES (?,?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, scope=excluded.scope, app_name=excluded.app_name`)
    .bind(c.var.user!.id, endpoint, p256dh, auth, scope, appName).run();
  return c.json({ ok: true });
});
app.post('/api/push/unsubscribe', async (c) => {
  let b: any; try { b = await c.req.json(); } catch { return c.json({ error: 'Invalid JSON' }, 400); }
  const endpoint = String(b?.endpoint ?? '').slice(0, 1000);
  if (endpoint) await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return c.json({ ok: true });
});

/* Live notifications socket: every signed-in page keeps one open (public/js/live.js). */
app.get('/ws/notify', requireUser, async (c) => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') return c.text('Expected WebSocket upgrade', 426);
  const origin = c.req.header('origin');
  if (origin) { try { if (new URL(origin).host !== new URL(c.req.url).host) return c.text('Bad origin', 403); } catch { return c.text('Bad origin', 403); } }
  if (!c.env.NOTIFY) return c.text('Live notifications unavailable', 503);
  const u = c.var.user!;
  const unread = await c.env.DB.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0').bind(u.id).first<{ n: number }>();
  const h = new Headers(c.req.raw.headers); h.set('x-bl-unread', String(unread?.n ?? 0));
  return c.env.NOTIFY.get(c.env.NOTIFY.idFromName('u' + u.id)).fetch(new Request(c.req.raw, { headers: h }));
});

app.get('/ws/chat/:id{[0-9]+}', requireUser, async (c) => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') return c.text('Expected WebSocket upgrade', 426);
  const origin = c.req.header('origin');
  if (origin) { try { if (new URL(origin).host !== new URL(c.req.url).host) return c.text('Bad origin', 403); } catch { return c.text('Bad origin', 403); } }
  const u = c.var.user!;
  const conv = await loadConv(c, Number(c.req.param('id')));
  if (!conv) return c.text('Forbidden', 403);
  const h = new Headers(c.req.raw.headers);
  h.set('x-bl-uid', String(u.id)); h.set('x-bl-name', u.full_name || u.username); h.set('x-bl-conv', String(conv.id));
  return c.env.CHAT.get(c.env.CHAT.idFromName('conv' + conv.id)).fetch(new Request(c.req.raw, { headers: h }));
});

/* ---------------------------------------------------------------------- RFQ */
const rfqStatement = `SELECT r.*, (SELECT COUNT(*) FROM rfq_quotes q WHERE q.rfq_id = r.id) AS quote_count FROM rfqs r`;

app.get('/rfq', async (c) => {
  const u = c.var.user;
  const open = (await c.env.DB.prepare(`${rfqStatement} WHERE r.status = 'open' ORDER BY r.id DESC LIMIT 50`).all<any>()).results;
  const mine = u ? (await c.env.DB.prepare(`${rfqStatement} WHERE r.buyer_id = ? ORDER BY r.id DESC LIMIT 50`).bind(u.id).all<any>()).results : [];
  return page(c, 'Request for Quotation', rfqListPage(open, mine, !!u, c.req.query('msg')));
});

const loadCats = async (c: C) => (await c.env.DB.prepare('SELECT id, name FROM categories ORDER BY sort, name').all<any>()).results;

app.get('/rfq/new', requireUser, async (c) => page(c, 'Post a request', rfqNewPage(await loadCats(c), c.var.csrf, {}, undefined, await userCountry(c, c.var.user!.id))));

app.post('/rfq/new', requireUser, csrfCheck, async (c) => {
  const user = c.var.user!;
  const f = await form(c);
  const title = text(f.title, 150), qty = int(f.quantity, 1, 100_000_000);
  const tp = f.target_price?.trim() ? cents(f.target_price) : null;
  let err = '';
  if (title.length < 3) err = 'Please enter a title (at least 3 characters).';
  else if (!qty) err = 'Please enter a valid quantity.';
  else if (f.target_price?.trim() && tp == null) err = 'Target price must be a number like 12.50.';
  let catId: number | null = null;
  if (!err && f.category_id) {
    catId = int(f.category_id, 1, 1e12);
    if (!catId || !(await c.env.DB.prepare('SELECT 1 FROM categories WHERE id = ?').bind(catId).first())) err = 'Unknown category.';
  }
  if (err) return page(c, 'Post a request', rfqNewPage(await loadCats(c), c.var.csrf, f, err), 400);
  const row = await c.env.DB.prepare('INSERT INTO rfqs (buyer_id, title, description, category_id, quantity, unit, target_price, ship_to_country) VALUES (?,?,?,?,?,?,?,?) RETURNING id')
    .bind(user.id, title, text(f.description, 4000) || null, catId, qty, text(f.unit, 30) || 'piece', tp, text(f.ship_to_country, 80) || null).first<{ id: number }>();
  await emit(c, { type: 'rfq.created', rfqId: row!.id });
  return c.redirect(withMsg(`/rfq/${row!.id}`, 'msg', 'Your request was posted. Suppliers can now send quotes.'), 303);
});

async function loadRfq(c: C, id: number) {
  return c.env.DB.prepare('SELECT r.*, c.name AS category_name FROM rfqs r LEFT JOIN categories c ON c.id = r.category_id WHERE r.id = ?').bind(id).first<any>();
}

app.get('/rfq/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const r = await loadRfq(c, id);
  if (!r) return notFound(c, 'Request');
  const u = c.var.user;
  const isOwner = !!u && u.id === r.buyer_id;
  const quotes = isOwner
    ? (await c.env.DB.prepare(`SELECT q.*, v.slug AS vendor_slug, v.company_name, v.verified FROM rfq_quotes q JOIN vendors v ON v.id = q.vendor_id WHERE q.rfq_id = ? ORDER BY q.unit_price`).bind(id).all<any>()).results
    : (await c.env.DB.prepare('SELECT id FROM rfq_quotes WHERE rfq_id = ?').bind(id).all<any>()).results;
  return page(c, r.title, rfqDetailPage(r, quotes, isOwner, c.var.csrf, c.req.query('msg'), c.req.query('err')));
});

async function quoteAction(c: C, accept: boolean) {
  const user = c.var.user!;
  const rid = Number(c.req.param('id')), qid = Number(c.req.param('qid'));
  const back = `/rfq/${rid}`;
  const r = await c.env.DB.prepare('SELECT id, buyer_id, status, title FROM rfqs WHERE id = ?').bind(rid).first<any>();
  if (!r || r.buyer_id !== user.id) return notFound(c, 'Request');
  const q = await c.env.DB.prepare('SELECT q.id, q.status, v.user_id AS vendor_user FROM rfq_quotes q JOIN vendors v ON v.id = q.vendor_id WHERE q.id = ? AND q.rfq_id = ?').bind(qid, rid).first<any>();
  if (!q || q.status !== 'sent' || r.status !== 'open') return c.redirect(withMsg(back, 'err', 'This quote can no longer be changed.'), 303);
  const db = c.env.DB;
  if (accept) {
    await db.batch([
      db.prepare("UPDATE rfq_quotes SET status = 'accepted' WHERE id = ?").bind(qid),
      db.prepare("UPDATE rfq_quotes SET status = 'rejected' WHERE rfq_id = ? AND id != ? AND status = 'sent'").bind(rid, qid),
      db.prepare("UPDATE rfqs SET status = 'closed' WHERE id = ?").bind(rid),
    ]);
    await notify(c, q.vendor_user, 'rfq', `Your quote on "${r.title}" was accepted`, '/seller/rfq');
    return c.redirect(withMsg(back, 'msg', 'Quote accepted. Message the supplier to finalise the order.'), 303);
  }
  await db.prepare("UPDATE rfq_quotes SET status = 'rejected' WHERE id = ?").bind(qid).run();
  await notify(c, q.vendor_user, 'rfq', `Your quote on "${r.title}" was declined`, '/seller/rfq');
  return c.redirect(withMsg(back, 'msg', 'Quote rejected.'), 303);
}
app.post('/rfq/:id{[0-9]+}/quotes/:qid{[0-9]+}/accept', requireUser, csrfCheck, (c) => quoteAction(c, true));
app.post('/rfq/:id{[0-9]+}/quotes/:qid{[0-9]+}/reject', requireUser, csrfCheck, (c) => quoteAction(c, false));

/* ------------------------------------------------------------------ account */
app.get('/account', requireUser, async (c) => {
  const uid = c.var.user!.id;
  const db = c.env.DB;
  const u = await db.prepare(`SELECT id, email, username, full_name, phone, country, verified_phone, password_hash = ? AS no_password FROM users WHERE id = ?`).bind(NO_PASSWORD, uid).first<any>();
  const host = new URL(c.req.url).hostname;
  const sec = {
    passkeys: (await db.prepare('SELECT credential_id, name, device_type, rp_id, created_at, last_used_at FROM user_passkeys WHERE user_id = ? ORDER BY created_at DESC').bind(uid).all<any>()).results,
    ids: (await db.prepare('SELECT provider, email, created_at FROM auth_identities WHERE user_id = ? ORDER BY id').bind(uid).all<any>()).results,
    host,
    on: providers(c.env),
    bio: biometric(c.req.header('user-agent') || '').label,
  };
  const addrs = await userAddresses(c, uid);
  const editId = int(c.req.query('edit'), 1, 1e12);
  const notes = (await db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30').bind(uid).all<any>()).results;
  return page(c, 'My account', accountPage(u, addrs, notes, c.var.csrf, c.req.query('msg'), c.req.query('err'), editId ? addrs.find((a) => a.id === editId) ?? null : null, sec));
});

app.post('/account/profile', requireUser, csrfCheck, async (c) => {
  const f = await form(c);
  const phone = text(f.phone, 30);
  if (phone && !/^[+0-9()\-\s.]{6,30}$/.test(phone)) return c.redirect(withMsg('/account', 'err', 'Invalid phone number.'), 303);
  await c.env.DB.prepare('UPDATE users SET full_name = ?, phone = ?, country = ? WHERE id = ?').bind(text(f.full_name, 100) || null, phone || null, text(f.country, 80) || null, c.var.user!.id).run();
  return c.redirect(withMsg('/account', 'msg', 'Profile saved.'), 303);
});

app.post('/account/password', requireUser, csrfCheck, async (c) => {
  const f = await form(c);
  const row = await c.env.DB.prepare('SELECT password_hash, salt FROM users WHERE id = ?').bind(c.var.user!.id).first<{ password_hash: string; salt: string }>();
  // accounts made with WhatsApp / Google / LinkedIn have no password yet: they set one without a current one
  if (!row || (row.password_hash !== NO_PASSWORD && !(await verifyPassword(f.current ?? '', row.password_hash, row.salt)))) return c.redirect(withMsg('/account', 'err', 'Current password is incorrect.'), 303);
  if ((f.next ?? '').length < 8 || f.next.length > 200) return c.redirect(withMsg('/account', 'err', 'New password must be at least 8 characters.'), 303);
  if (f.next !== f.confirm) return c.redirect(withMsg('/account', 'err', 'Passwords do not match.'), 303);
  const { hash, salt } = await hashPassword(f.next);
  await c.env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, c.var.user!.id).run();
  return c.redirect(withMsg('/account', 'msg', 'Password updated.'), 303);
});

app.post('/account/address', requireUser, csrfCheck, async (c) => {
  const uid = c.var.user!.id;
  const f = await form(c);
  const pa = parseAddress(f);
  const id = int(f.id, 1, 1e12);
  if (!pa.ok) return c.redirect(withMsg(id ? `/account?edit=${id}` : '/account', 'err', pa.error), 303);
  const a = pa.v, db = c.env.DB;
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?').bind(uid).first<{ n: number }>())!.n;
  let aid = id;
  if (id) {
    const res = await db.prepare('UPDATE addresses SET full_name=?, phone=?, line1=?, line2=?, city=?, state=?, postal=?, country=? WHERE id = ? AND user_id = ?')
      .bind(a.full_name, a.phone, a.line1, a.line2, a.city, a.state, a.postal, a.country, id, uid).run();
    if (!res.meta.changes) return notFound(c, 'Address');
  } else {
    if (count >= 20) return c.redirect(withMsg('/account', 'err', 'Address limit reached.'), 303);
    const row = await db.prepare('INSERT INTO addresses (user_id, full_name, phone, line1, line2, city, state, postal, country, is_default) VALUES (?,?,?,?,?,?,?,?,?,0) RETURNING id')
      .bind(uid, a.full_name, a.phone, a.line1, a.line2, a.city, a.state, a.postal, a.country).first<{ id: number }>();
    aid = row!.id;
  }
  if (f.is_default === '1' || count === 0) {
    await db.batch([db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').bind(uid), db.prepare('UPDATE addresses SET is_default = 1 WHERE id = ? AND user_id = ?').bind(aid, uid)]);
  }
  return c.redirect(withMsg('/account', 'msg', 'Address saved.'), 303);
});

app.post('/account/address/:id{[0-9]+}/default', requireUser, csrfCheck, async (c) => {
  const uid = c.var.user!.id, id = Number(c.req.param('id'));
  const own = await c.env.DB.prepare('SELECT 1 FROM addresses WHERE id = ? AND user_id = ?').bind(id, uid).first();
  if (!own) return notFound(c, 'Address');
  await c.env.DB.batch([c.env.DB.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').bind(uid), c.env.DB.prepare('UPDATE addresses SET is_default = 1 WHERE id = ? AND user_id = ?').bind(id, uid)]);
  return c.redirect(withMsg('/account', 'msg', 'Default address updated.'), 303);
});

app.post('/account/address/:id{[0-9]+}/delete', requireUser, csrfCheck, async (c) => {
  await c.env.DB.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').bind(Number(c.req.param('id')), c.var.user!.id).run();
  return c.redirect(withMsg('/account', 'msg', 'Address deleted.'), 303);
});

app.post('/account/notifications/read', requireUser, csrfCheck, async (c) => {
  await c.env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').bind(c.var.user!.id).run();
  return c.redirect('/account', 303);
});

export default app;
