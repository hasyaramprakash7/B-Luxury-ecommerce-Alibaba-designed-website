#!/usr/bin/env node
// Generates demo data (SQL + SVG media) and loads it into the LOCAL D1 + R2 used by `wrangler dev`.
//
//   node scripts/seed.mjs                       # migrate + generate + load into .wrangler/state
//   node scripts/seed.mjs --persist-to .wrangler/state-a1
//   node scripts/seed.mjs --generate-only       # only write seed/out/{seed.sql,media/,manifest.json}
//   node scripts/seed.mjs --remote              # load into the REMOTE (deployed) D1/R2 (use with care)
//   ADMIN_PASSWORD=... node scripts/seed.mjs    # otherwise a random admin password is printed
//
// WARNING: seed.sql first DELETEs all marketplace data (dev/demo databases only).
import { webcrypto, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, VENDORS, BUYERS, REVIEW_TEXTS, RFQS } from '../seed/data.mjs';
import { productSvg, logoSvg, bannerSvg, iconFor, hash } from '../seed/svg.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const PERSIST = opt('--persist-to', '.wrangler/state');
const REMOTE = flag('--remote');
const DB_NAME = 'bluxury-db';
const BUCKET = 'bluxury-media';
const OUT = join(ROOT, 'seed', 'out');
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || randomBytes(9).toString('base64url');

// ── deterministic RNG ──
let seedState = 20261202;
const rnd = () => { seedState |= 0; seedState = (seedState + 0x6d2b79f5) | 0; let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ── PBKDF2 (same format as src/lib/auth.ts) ──
async function hashPassword(pw) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { hash: Buffer.from(bits).toString('base64'), salt: Buffer.from(salt).toString('base64') };
}

// ── SQL helpers ──
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(s);
const q = (v) => v instanceof Raw ? v.s : v == null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const stmts = [];
const insert = (table, row) => stmts.push(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.values(row).map(q).join(',')});`);
const ago = (days, hours = 0) => raw(`datetime('now','-${days} days','-${hours} hours')`);
const cents = (usd) => Math.max(1, Math.round(usd * 100));

const media = []; // {key, svg}
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

async function build() {
  // wipe (children first)
  for (const t of ['notifications', 'page_views', 'reviews', 'wishlist', 'messages', 'conversations', 'rfq_quotes', 'rfqs', 'order_events', 'order_items', 'orders', 'addresses', 'product_variants', 'price_tiers', 'product_images', 'products'])
    stmts.push(`DELETE FROM ${t};`);
  stmts.push('DELETE FROM categories WHERE parent_id IS NOT NULL;', 'DELETE FROM categories;', 'DELETE FROM vendors;', 'DELETE FROM users;');
  stmts.push("DELETE FROM sqlite_sequence WHERE name IN ('notifications','page_views','reviews','messages','conversations','rfq_quotes','rfqs','order_events','order_items','orders','addresses','product_variants','price_tiers','product_images','products','categories','vendors','users');");

  // categories
  const catId = {}; let cid = 0;
  CATEGORIES.forEach(([slug, name, icon], i) => { catId[slug] = ++cid; insert('categories', { id: cid, slug, name, parent_id: null, icon, sort: i }); });
  CATEGORIES.forEach(([slug, , , subs]) => subs.forEach(([ss, sn], j) => { catId[ss] = ++cid; insert('categories', { id: cid, slug: ss, name: sn, parent_id: catId[slug], icon: null, sort: j }); }));
  const catTop = Object.fromEntries(CATEGORIES.flatMap(([slug, , , subs]) => [[slug, slug], ...subs.map(([s]) => [s, slug])]));

  // users
  const admin = await hashPassword(ADMIN_PASSWORD);
  const demo = await hashPassword(DEMO_PASSWORD); // shared hash+salt for all demo accounts
  let uid = 0;
  insert('users', { id: ++uid, email: 'admin@bluxury.test', username: 'admin', password_hash: admin.hash, salt: admin.salt, role: 'admin', full_name: 'Platform Admin', country: 'United States', created_at: ago(120) });
  const buyerUid = BUYERS.map((b, i) => { insert('users', { id: ++uid, email: b.email, username: b.username, password_hash: demo.hash, salt: demo.salt, role: 'buyer', full_name: b.name, country: b.country, created_at: ago(60 - i * 7) }); return uid; });

  const vendorIds = [], vendorUserIds = []; const productRows = []; // {id, vendorIdx, price tiers...}
  let vid = 0, pid = 0;
  for (const [vi, v] of VENDORS.entries()) {
    const userId = ++uid; vid++; vendorIds.push(vid); vendorUserIds.push(userId);
    insert('users', { id: userId, email: `${v.username}@demo.test`, username: v.username, password_hash: demo.hash, salt: demo.salt, role: 'vendor', full_name: v.company, country: v.country, created_at: ago(100 - vi * 5) });
    const mainIcon = iconFor(v.products[0][1]);
    const logoKey = `vendors/${vid}/logo.svg`, bannerKey = `vendors/${vid}/banner.svg`;
    media.push({ key: logoKey, svg: logoSvg({ name: v.company, hue: v.hue }) }, { key: bannerKey, svg: bannerSvg({ name: v.company, tagline: v.tagline, hue: v.hue, icon: mainIcon }) });
    insert('vendors', {
      id: vid, user_id: userId, slug: v.slug, company_name: v.company, tagline: v.tagline, description: v.about, country: v.country, city: v.city,
      year_established: v.est, employees: v.employees, main_categories: v.cats, business_type: v.type, logo_key: logoKey, banner_key: bannerKey,
      verified: v.verified, trade_assurance: 1, response_hours: v.response, on_time_rate: v.ontime, rating: 0, rating_count: 0, revenue_range: v.revenue,
      certifications: JSON.stringify(v.certs), theme_color: `#${[0, 1, 2].map((k) => Math.round(120 + 100 * Math.abs(Math.sin((v.hue + k * 120) * Math.PI / 180))).toString(16).padStart(2, '0')).join('')}`,
      status: 'active', approval_status: 'approved', approved_at: ago(100 - vi * 5), created_at: ago(100 - vi * 5),
    });

    for (const [title, cat, priceUsd, moq, unit, variants, specs] of v.products) {
      pid++;
      const p3 = cents(priceUsd), p2 = Math.max(p3 + 1, Math.round(p3 * 1.1)), p1 = Math.max(p2 + 1, Math.round(p3 * 1.22));
      const t = [[moq, moq * 5 - 1, p1], [moq * 5, moq * 20 - 1, p2], [moq * 20, null, p3]];
      const old = rnd() < 0.5 ? Math.round(p1 * (1.2 + rnd() * 0.25)) : null;
      const sold = Math.round(Math.pow(rnd(), 2) * 6000) + ri(15, 120);
      const desc = `${title} by ${v.company}.\n\nManufactured in ${v.city}, ${v.country} with strict quality control (${v.certs.slice(0, 3).join(', ')}). Available in bulk with tiered pricing from ${moq} ${unit}s, and ${rnd() < 0.6 ? 'custom logo / OEM service on request' : 'standard catalogue configuration'}.\n\nSamples ship within a few days; Trade Assurance covers payment and delivery for qualified orders.`;
      insert('products', {
        id: pid, vendor_id: vid, category_id: catId[cat], title, slug: slugify(title), description: desc, specs: JSON.stringify(specs), moq, unit, base_price: p3, old_price: old,
        sample_price: Math.round(p1 * 1.8), stock: ri(300, 50000), lead_time_days: ri(3, 25), customizable: rnd() < 0.6 ? 1 : 0, instant_order: rnd() < 0.35 ? 1 : 0,
        sold_count: sold, rating: 0, rating_count: 0, status: 'active', created_at: ago(ri(2, 80), ri(0, 23)),
      });
      t.forEach(([mn, mx, pr]) => insert('price_tiers', { product_id: pid, min_qty: mn, max_qty: mx, price: pr }));
      variants.forEach(([name, opts]) => insert('product_variants', { product_id: pid, name, options: JSON.stringify(opts) }));
      const nImg = ri(2, 5), tags = ['', 'Side view', 'Detail', 'In use', 'Package'];
      for (let k = 0; k < nImg; k++) {
        const key = `vendors/${vid}/p${pid}-${k + 1}.svg`;
        media.push({ key, svg: productSvg({ title, vendor: v.company, icon: iconFor(cat), hue: v.hue + (hash(title) % 30) - 15, view: k, tag: tags[k] }) });
        insert('product_images', { product_id: pid, r2_key: key, sort: k });
      }
      productRows.push({ id: pid, vi, vid, tiers: t, title, image: `vendors/${vid}/p${pid}-1.svg`, moq });
    }
  }

  // reviews + aggregates
  const vAgg = vendorIds.map(() => ({ sum: 0, n: 0 }));
  for (const p of productRows) {
    const authors = [...buyerUid].sort(() => rnd() - 0.5).slice(0, ri(1, 4));
    let sum = 0;
    authors.forEach((u) => { const [rt, body] = pick(REVIEW_TEXTS); sum += rt; insert('reviews', { product_id: p.id, vendor_id: p.vid, user_id: u, rating: rt, body, created_at: ago(ri(1, 60)) }); });
    const avg = Math.round((sum / authors.length) * 10) / 10;
    stmts.push(`UPDATE products SET rating=${avg}, rating_count=${authors.length} WHERE id=${p.id};`);
    vAgg[p.vi].sum += sum; vAgg[p.vi].n += authors.length;
  }
  vAgg.forEach((a, i) => stmts.push(`UPDATE vendors SET rating=${Math.round((a.sum / a.n) * 10) / 10}, rating_count=${a.n} WHERE id=${vendorIds[i]};`));

  // orders for the demo buyer
  const tierPrice = (p, qty) => (p.tiers.find(([mn, mx]) => qty >= mn && (mx == null || qty <= mx)) || p.tiers[0])[2];
  const ORDERS = [[0, 1, [[1, 200]], 'completed', 40], [0, 2, [[1, 30]], 'delivered', 12], [0, 0, [[1, 50], [5, 60]], 'shipped', 5], [0, 3, [[2, 20]], 'processing', 2], [1, 1, [[2, 100]], 'paid', 1], [0, 4, [[2, 3]], 'pending', 0]];
  const addr = JSON.stringify({ full_name: 'Jordan Rivera', phone: '+1 555 0100', line1: '500 Market Street', city: 'San Francisco', state: 'CA', postal: '94105', country: 'United States' });
  const flow = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed'];
  ORDERS.forEach(([b, vi, items, status, days], i) => {
    const oid = i + 1; const lines = items.map(([pi, qty]) => { const p = productRows[vi * 10 + pi - 1] ?? productRows[vi * 10]; return { p, qty, price: tierPrice(p, qty) }; });
    const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0), shipping = ri(2000, 9000);
    const paidish = status !== 'pending';
    insert('orders', { id: oid, buyer_id: buyerUid[b], vendor_id: vendorIds[vi], status, payment_status: !paidish ? 'unpaid' : (status === 'completed' ? 'released' : 'escrow'), subtotal, shipping, total: subtotal + shipping, shipping_address: addr, shipping_method: 'Sea freight', tracking_no: ['shipped', 'delivered', 'completed'].includes(status) ? 'BL' + (700000 + oid * 137) : null, note: null, created_at: ago(days), updated_at: ago(Math.max(0, days - 1)) });
    lines.forEach((l) => insert('order_items', { order_id: oid, product_id: l.p.id, title: l.p.title, image_key: l.p.image, variant: null, qty: l.qty, unit_price: l.price }));
    flow.slice(0, flow.indexOf(status) + 1).forEach((s, k) => insert('order_events', { order_id: oid, status: s, note: null, created_at: ago(Math.max(0, days - k)) }));
  });

  // RFQs
  RFQS.forEach((r, i) => {
    insert('rfqs', { id: i + 1, buyer_id: buyerUid[r.buyer], title: r.title, description: r.desc, category_id: catId[r.cat], quantity: r.qty, unit: r.unit, target_price: r.target, ship_to_country: r.ship, status: 'open', created_at: ago(ri(1, 10)) });
    r.quotes.forEach(([slug, price, moq, lead, msg]) => insert('rfq_quotes', { rfq_id: i + 1, vendor_id: vendorIds[VENDORS.findIndex((x) => x.slug === slug)], unit_price: price, moq, lead_time_days: lead, message: msg, status: 'sent' }));
  });

  // inquiry conversation
  insert('conversations', { id: 1, buyer_id: buyerUid[0], vendor_id: vendorIds[1], product_id: 11, subject: 'Wireless Earbuds Bluetooth 5.3', last_message_at: ago(0, 3) });
  insert('messages', { conversation_id: 1, sender_id: buyerUid[0], body: 'Hello, can you print our logo on the charging case? We would start with 500 pieces.', is_inquiry: 1, created_at: ago(0, 5) });
  insert('messages', { conversation_id: 1, sender_id: vendorUserIds[1], body: 'Hi! Yes, laser engraving and silk-screen are both available. MOQ for custom logo is 500 pcs.', is_inquiry: 0, created_at: ago(0, 3) });
  insert('wishlist', { user_id: buyerUid[0], product_id: 3 });
  insert('wishlist', { user_id: buyerUid[0], product_id: 22 });

  // page views for dashboards
  vendorIds.forEach((id, vi) => { for (let d = 0; d < 14; d++) for (let k = 0; k < ri(3, 9); k++) stmts.push(`INSERT INTO page_views (vendor_id, product_id, day) VALUES (${id}, ${rnd() < 0.7 ? vi * 10 + ri(1, 10) : 'NULL'}, date('now','-${d} days'));`); });

  return { vendors: vid, products: pid, categories: cid, images: media.length };
}

function wrangler(cmdArgs) {
  const bin = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const r = spawnSync(process.execPath, [bin, ...cmdArgs], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) { console.error('wrangler failed: ' + cmdArgs.slice(0, 3).join(' ')); process.exit(r.status || 1); }
}

const stats = await build();
if (existsSync(join(OUT, 'media'))) rmSync(join(OUT, 'media'), { recursive: true, force: true });
mkdirSync(join(OUT, 'media'), { recursive: true });
writeFileSync(join(OUT, 'seed.sql'), stmts.join('\n') + '\n');
const manifest = media.map((m) => { const f = join(OUT, 'media', m.key.replace(/\//g, '__')); writeFileSync(f, m.svg); return { key: m.key, file: f }; });
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`Generated seed/out/seed.sql (${stmts.length} statements) + ${media.length} SVG files:`, stats);

if (!flag('--generate-only')) {
  const where = REMOTE ? ['--remote'] : ['--local', '--persist-to', PERSIST];
  if (!REMOTE) wrangler(['d1', 'migrations', 'apply', DB_NAME, '--local', '--persist-to', PERSIST]);
  wrangler(['d1', 'execute', DB_NAME, ...where, '--file', join(OUT, 'seed.sql'), '-y']);
  wrangler(['r2', 'bulk', 'put', BUCKET, '--filename', join(OUT, 'manifest.json'), '--content-type', 'image/svg+xml', '--cache-control', 'public, max-age=31536000', ...where, '-y']);
  console.log('\nSeed loaded (' + (REMOTE ? 'remote' : 'local, ' + PERSIST) + ').');
}
console.log(`
Demo accounts
  admin   admin@bluxury.test   (username: admin)   password: ${ADMIN_PASSWORD}${process.env.ADMIN_PASSWORD ? '' : '   <- random; set ADMIN_PASSWORD to choose'}
  buyer   buyer@demo.test      (username: buyer)    password: ${DEMO_PASSWORD}   (also maria/kenji/amara/lars @demo.test)
  vendors <username>@demo.test password: ${DEMO_PASSWORD}   usernames: ${VENDORS.map((v) => v.username).join(', ')}
  stores  ${VENDORS.map((v) => '/' + v.slug).join('  ')}`);
