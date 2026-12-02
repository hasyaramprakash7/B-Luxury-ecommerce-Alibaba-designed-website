// End-to-end smoke test. No dependencies, Node 24+.   Usage: BASE_URL=http://localhost:8805 node test/smoke.mjs
const BASE = (process.env.BASE_URL || 'http://localhost:8787').replace(/\/$/, '');
const RUN = Date.now().toString(36);
const results = [];
const state = { home: '' };

class Jar {
  c = new Map();
  absorb(res) {
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = sc.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      if (v === '' || attrs.some((a) => /max-age=0/i.test(a))) this.c.delete(k); else this.c.set(k, v);
    }
  }
  header() { return [...this.c].map(([k, v]) => `${k}=${v}`).join('; '); }
}

async function req(jar, path, { method = 'GET', form, json, headers = {} } = {}) {
  const h = { ...headers, 'user-agent': 'bluxury-smoke', origin: BASE };
  if (jar.c.size) h.cookie = jar.header();
  let body;
  if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
  if (json) { body = JSON.stringify(json); h['content-type'] = 'application/json'; }
  let url = path.startsWith('http') ? path : BASE + path;
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, { method, headers: h, body, redirect: 'manual' });
    jar.absorb(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      // 303/302 -> follow with GET; remember where we ended
      url = new URL(loc, url).toString(); method = 'GET'; body = undefined; delete h['content-type'];
      if (jar.c.size) h.cookie = jar.header();
      continue;
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, url };
  }
  throw new Error('too many redirects');
}

const csrfOf = (html) => (html.match(/name="_csrf"\s+value="([^"]+)"/) || html.match(/value="([^"]+)"\s+name="_csrf"/) || [])[1];

/** Parse a <form> (whose action matches `actionRe`) into {action, fields}. */
function findForm(html, actionRe) {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const action = (m[1].match(/action="([^"]*)"/i) || [])[1] ?? '';
    if (!actionRe.test(action)) continue;
    const fields = {};
    const radios = new Set();
    for (const i of m[2].matchAll(/<input\b([^>]*)>/gi)) {
      const a = i[1];
      const name = (a.match(/name="([^"]*)"/) || [])[1];
      if (!name) continue;
      const type = ((a.match(/type="([^"]*)"/) || [])[1] || 'text').toLowerCase();
      const value = (a.match(/value="([^"]*)"/) || [])[1] ?? '';
      const checked = /\bchecked\b/.test(a);
      if (type === 'checkbox') { if (checked) fields[name] = value || 'on'; }
      else if (type === 'radio') { if (checked || !radios.has(name)) { if (!(name in fields) || checked) fields[name] = value; } radios.add(name); }
      else if (type === 'submit' || type === 'button') continue;
      else fields[name] = value.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    }
    for (const s of m[2].matchAll(/<select\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/select>/gi)) {
      const sel = s[2].match(/<option[^>]*selected[^>]*value="([^"]*)"/) || s[2].match(/<option[^>]*value="([^"]*)"[^>]*selected/) || [...s[2].matchAll(/<option[^>]*value="([^"]+)"/g)][0];
      fields[s[1]] = sel ? sel[1] : '';
    }
    for (const t of m[2].matchAll(/<textarea\b[^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/textarea>/gi)) fields[t[1]] ??= t[2];
    return { action: action.replace(/&amp;/g, '&'), fields };
  }
  return null;
}
const SAMPLE = { full_name: 'Smoke Buyer', name: 'Smoke Buyer', phone: '+15555550123', line1: '1 Test Street', city: 'Testville', postal: '12345', state: 'TS', country: 'United States' };
function fillAddress(fields) {
  for (const k of Object.keys(fields)) {
    if (fields[k] !== '') continue;
    const key = Object.keys(SAMPLE).find((s) => k === s || k.endsWith('_' + s) || k.endsWith(s));
    if (key) fields[k] = SAMPLE[key];
  }
}

async function step(name, fn) {
  const t = Date.now();
  try { const note = await fn(); results.push({ name, ok: true, ms: Date.now() - t, note }); }
  catch (e) { results.push({ name, ok: false, ms: Date.now() - t, note: e.message }); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const anon = new Jar();
const seller = new Jar();
const buyer = new Jar();
const company = `Smoke Test Co ${RUN}`;
const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const pw = 'Sm0ke-test-pass!';
let productHref = null;

await step('home returns 200', async () => {
  const r = await req(anon, '/');
  assert(r.status === 200, `status ${r.status}`);
  assert(/B Luxury/i.test(r.text), 'brand missing');
  state.home = r.text;
  productHref = (r.text.match(/href="(\/p\/\d+[^"]*)"/) || [])[1] || null;
});

await step('security headers present', async () => {
  const r = await req(anon, '/');
  const need = ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'content-security-policy'];
  const miss = need.filter((h) => !r.headers.get(h));
  assert(!miss.length, 'missing: ' + miss.join(', '));
});

await step('search works', async () => {
  const r = await req(anon, '/search?q=a');
  assert(r.status === 200, `status ${r.status}`);
  if (!productHref) productHref = (r.text.match(/href="(\/p\/\d+[^"]*)"/) || [])[1] || null;
  const j = await req(anon, '/api/search?q=steel&mode=keyword');
  assert(j.status === 200 && JSON.parse(j.text).results, 'api search bad');
  const ai = await req(anon, '/api/search?q=' + encodeURIComponent('500 pcs bottles under $4') + '&mode=ai');
  assert(ai.status === 200 && JSON.parse(ai.text).intent, 'AI mode search bad');
});

await step('product page renders', async () => {
  if (!productHref) {
    const r = await req(anon, '/search?q=');
    productHref = (r.text.match(/href="(\/p\/\d+[^"]*)"/) || [])[1] || null;
  }
  assert(productHref, 'no product links found on home/search (run the seed first: npm run db:seed:local)');
  const r = await req(anon, productHref);
  assert(r.status === 200, `status ${r.status} for ${productHref}`);
  return productHref;
});

await step('JSON api: categories, product, health', async () => {
  const c = await req(anon, '/api/categories');
  assert(c.status === 200 && Array.isArray(JSON.parse(c.text).categories), 'categories bad');
  if (productHref) {
    const id = productHref.match(/\/p\/(\d+)/)[1];
    const p = await req(anon, '/api/products/' + id);
    assert(p.status === 200 && JSON.parse(p.text).id == id, 'product json bad');
  }
  const h = await req(anon, '/api/health/deep');
  assert(h.status === 200, 'deep health ' + h.status + ' ' + h.text.slice(0, 200));
  const t = await req(anon, '/api/track', { method: 'POST', json: { event: 'smoke' } });
  assert(t.status === 202, 'track ' + t.status);
});

await step('seller signup creates store and /seller shows store link', async () => {
  const g = await req(seller, '/signup?as=seller');
  const csrf = csrfOf(g.text);
  const r = await req(seller, '/signup', { method: 'POST', form: { _csrf: csrf, as: 'seller', company, email: `smoke+${RUN}@example.com`, username: `smoke_${RUN}`, password: pw, country: 'United States' } });
  assert(r.status === 200, `signup final status ${r.status}: ${r.text.slice(0, 200)}`);
  const s = await req(seller, '/seller');
  assert(s.status === 200, `/seller status ${s.status}`);
  assert(s.text.includes('/' + slug), `store link /${slug} not shown on /seller`);
});

await step('logout then login redirects to /seller', async () => {
  await req(seller, '/logout');
  const g = await req(seller, '/login');
  const r = await req(seller, '/login', { method: 'POST', form: { _csrf: csrfOf(g.text), username: `smoke_${RUN}`, password: pw } });
  assert(r.status === 200 && /\/seller/.test(r.url), `landed on ${r.url} (${r.status})`);
});

await step('new business is hidden until the main admin approves it', async () => {
  const hidden = await req(anon, '/' + slug);
  assert(hidden.status === 404, `pending store should be hidden, got ${hidden.status}`);
  const u = process.env.SMOKE_ADMIN_USER, pw = process.env.SMOKE_ADMIN_PASS;
  if (!u || !pw) { console.log('        (set SMOKE_ADMIN_USER / SMOKE_ADMIN_PASS to test approval; skipping)'); return; }
  const admin = new Jar();
  const g = await req(admin, '/login');
  await req(admin, '/login', { method: 'POST', form: { _csrf: csrfOf(g.text), username: u, password: pw } });
  const list = await req(admin, '/admin/main/businesses?status=pending&q=' + encodeURIComponent(slug));
  const id = (list.text.match(/\/admin\/main\/businesses\/(\d+)/) || [])[1];
  assert(id, 'pending business not listed for the main admin');
  const detail = await req(admin, `/admin/main/businesses/${id}`);
  const ok = await req(admin, `/admin/main/businesses/${id}/approve`, { method: 'POST', form: { _csrf: csrfOf(detail.text) } });
  assert(ok.status === 200, `approve status ${ok.status}`);
});

await step('public store /:slug shows only that vendor', async () => {
  if (!process.env.SMOKE_ADMIN_USER) return;
  const r = await req(anon, '/' + slug);
  assert(r.status === 200, `status ${r.status}`);
  assert(r.text.includes(company), 'company name missing on store page');
  assert(!/href="\/p\/\d+/.test(r.text), 'store page lists products from other vendors');
  const p = await req(anon, `/${slug}/products`);
  assert(p.status === 200, `/products status ${p.status}`);
  assert(!/href="\/p\/\d+/.test(p.text), 'store products page leaks other vendors');
});

await step('reserved slug rejected', async () => {
  for (const name of ['admin', 'api', 'login']) {
    const r = await req(anon, '/api/auth/check-slug?name=' + name);
    const j = JSON.parse(r.text);
    assert(j.slug !== name && j.available === false, `"${name}" was allowed as slug (${j.slug})`);
  }
  const r = await req(anon, '/admin');
  assert(r.status !== 404, '/admin must be a platform route, got 404');
});

await step('admin area blocked for anonymous & sellers', async () => {
  const a = await req(new Jar(), '/admin');
  assert(/login/.test(a.url) || a.status === 401 || a.status === 403, `anonymous reached /admin: ${a.status} ${a.url}`);
  assert(seller.c.has('bl_session'), 'seller session missing (earlier step failed)');
  const s = await req(seller, '/admin');
  assert(s.status === 403, `seller got ${s.status} on /admin`);
});

await step('buyer: signup -> cart -> checkout -> order', async () => {
  const g = await req(buyer, '/signup');
  const r = await req(buyer, '/signup', { method: 'POST', form: { _csrf: csrfOf(g.text), as: 'buyer', email: `buyer+${RUN}@example.com`, username: `buyer_${RUN}`, password: pw, full_name: 'Smoke Buyer', country: 'United States' } });
  assert(buyer.c.has('bl_session'), `buyer signup failed (status ${r.status})`);
  assert(productHref, 'no product to buy');
  const pp = await req(buyer, productHref);
  const add = findForm(pp.text, /\/cart\/add|\/cart/);
  assert(add, 'no add-to-cart form on product page');
  fillAddress(add.fields);
  if ('qty' in add.fields && !add.fields.qty) add.fields.qty = '1';
  const a = await req(buyer, add.action || '/cart/add', { method: 'POST', form: add.fields });
  assert(a.status === 200, `add to cart status ${a.status}`);
  const cart = await req(buyer, '/cart');
  assert(cart.status === 200 && /\/checkout/.test(cart.text), 'cart has no checkout form (add failed?)');
  const link = (cart.text.match(/href="(\/checkout\?[^"]*)"/) || [])[1];
  assert(link, 'no checkout link in cart');
  const coPage = await req(buyer, link.replace(/&amp;/g, '&'));
  const co = findForm(coPage.text, /\/checkout/);
  assert(co, 'no checkout form on checkout page');
  fillAddress(co.fields);
  for (const k of Object.keys(co.fields)) if (/^a_/.test(k) && co.fields[k] === '') co.fields[k] = SAMPLE[k.slice(2)] ?? 'x';
  if ('address_id' in co.fields && !co.fields.address_id) co.fields.address_id = 'new';
  const o = await req(buyer, co.action || '/checkout', { method: 'POST', form: co.fields });
  assert(o.status === 200, `checkout status ${o.status}: ${o.text.replace(/<[^>]+>/g, ' ').slice(0, 200)}`);
  const orders = await req(buyer, '/orders');
  assert(orders.status === 200 && /\/orders\/\d+/.test(orders.text), 'no order listed on /orders');
});

await step('404 handling', async () => {
  const r = await req(anon, '/definitely-not-a-real-page-' + RUN + '/x/y');
  assert(r.status === 404, `status ${r.status}`);
  const r2 = await req(anon, '/p/99999999');
  assert(r2.status === 404, `missing product status ${r2.status}`);
  const r3 = await req(anon, '/api/nope');
  assert(r3.status === 404, `api 404 status ${r3.status}`);
});

await step('AI mode page and CSRF on POST', async () => {
  const r = await req(anon, '/ai?q=' + encodeURIComponent('300 pcs cotton t-shirts'));
  assert(r.status === 200 && /Post as RFQ/.test(r.text), 'AI page incomplete');
  const bad = await req(seller, '/api/ai/describe', { method: 'POST', json: { title: 'x' } });
  assert(bad.status === 403, `describe without csrf got ${bad.status}`);
});

console.log(`\nBluxury smoke test against ${BASE}\n${'-'.repeat(60)}`);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name} (${r.ms}ms)${r.note ? '\n        ' + r.note : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log('-'.repeat(60) + `\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
