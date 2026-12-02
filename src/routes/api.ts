// A5 owns. JSON API + AI Mode page. KV-based rate limiting; all AI features degrade gracefully.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { usd } from '../types';
import { timingSafeEqual } from '../lib/auth';
import { html, raw } from '../lib/html';
import { layout } from '../views/layout';
import { semanticSearch, keywordSearch, understandQuery, suggestQueries, generateDescription, type Intent, type ProductHit } from '../ai';

const app = new Hono<AppEnv>();
type C = Context<AppEnv>;

async function limited(c: C, bucket: string, max: number, windowSec = 60): Promise<boolean> {
  try {
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local';
    const slot = Math.floor(Date.now() / 1000 / windowSec);
    const key = `rl:${bucket}:${ip}:${slot}`;
    const n = parseInt((await c.env.KV.get(key)) ?? '0', 10) + 1;
    if (n > max) return true;
    await c.env.KV.put(key, String(n), { expirationTtl: Math.max(60, windowSec * 2) });
  } catch { /* KV hiccup: fail open */ }
  return false;
}
const tooMany = (c: C) => { c.header('Retry-After', '30'); return c.json({ error: 'rate_limited' }, 429); };

app.use('/api/*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
});

const toJson = (h: ProductHit) => ({
  id: h.id, title: h.title, price_cents: h.base_price, price: usd(h.base_price), moq: h.moq, unit: h.unit,
  url: `/p/${h.id}`, image: h.image_key ? `/media/${h.image_key}` : null, vendor: { id: h.vendor_id, name: h.company_name, url: `/${h.slug}` },
});

function rfqLink(i: Intent, raw: string): string {
  const p = new URLSearchParams({ title: i.product || raw.slice(0, 80), description: raw.slice(0, 500) });
  if (i.quantity) p.set('quantity', String(i.quantity));
  if (i.maxPriceCents) p.set('target_price', (i.maxPriceCents / 100).toFixed(2));
  if (i.country) p.set('ship_to_country', i.country);
  return '/rfq/new?' + p.toString();
}

async function runSearch(c: C, q: string, mode: string) {
  if (mode === 'ai') {
    const intent = await understandQuery(c.env, q);
    const query = [intent.product, ...intent.keywords].join(' ').trim() || q;
    const [sem, suggestions] = await Promise.all([semanticSearch(c.env, query, 12), suggestQueries(c.env, q)]);
    let hits = sem.hits;
    if (intent.maxPriceCents) { const cheap = hits.filter((h) => h.base_price <= intent.maxPriceCents!); if (cheap.length) hits = cheap; }
    return { mode: 'ai' as const, query: q, intent, engine: sem.engine, aiAvailable: intent.viaAI, suggestions: suggestions ?? [], rfq_url: rfqLink(intent, q), hits };
  }
  const hits = await keywordSearch(c.env, q, 20);
  return { mode: 'keyword' as const, query: q, intent: null, engine: 'keyword' as const, aiAvailable: false, suggestions: [] as string[], rfq_url: null, hits };
}

app.get('/api/search', async (c) => {
  if (await limited(c, 'search', 60)) return tooMany(c);
  const q = (c.req.query('q') ?? '').trim().slice(0, 300);
  if (!q) return c.json({ error: 'q required' }, 400);
  const mode = c.req.query('mode') === 'ai' ? 'ai' : 'keyword';
  if (mode === 'ai' && (await limited(c, 'ai', 15))) return tooMany(c);
  const r = await runSearch(c, q, mode);
  return c.json({ ...r, hits: undefined, results: r.hits.map(toJson), count: r.hits.length });
});

app.post('/api/ai/describe', async (c) => {
  const u = c.get('user');
  if (!u) return c.json({ error: 'auth required' }, 401);
  if (u.role !== 'vendor' && u.role !== 'admin') return c.json({ error: 'sellers only' }, 403);
  let body: any = {};
  try { body = await c.req.json(); } catch { /* ignore */ }
  const tok = c.req.header('x-csrf-token') ?? body?._csrf;
  if (!c.get('csrf') || !tok || !timingSafeEqual(String(tok), c.get('csrf'))) return c.json({ error: 'bad csrf' }, 403);
  if (await limited(c, 'describe', 10)) return tooMany(c);
  const title = String(body?.title ?? '').trim().slice(0, 200);
  if (!title) return c.json({ error: 'title required' }, 400);
  const description = await generateDescription(c.env, { title, category: String(body?.category ?? '').slice(0, 100), keywords: String(body?.keywords ?? '').slice(0, 300) });
  if (!description) return c.json({ error: 'ai_unavailable', description: null }, 503);
  return c.json({ description });
});

app.get('/api/categories', async (c) => {
  let cached: string | null = null;
  try { cached = await c.env.KV.get('cache:api_categories'); } catch { /* ignore */ }
  if (cached) { c.header('Cache-Control', 'public, max-age=300'); return c.body(cached, 200, { 'Content-Type': 'application/json' }); }
  const rows = (await c.env.DB.prepare('SELECT id, slug, name, parent_id, icon FROM categories ORDER BY sort, name').all<{ id: number; slug: string; name: string; parent_id: number | null; icon: string | null }>()).results ?? [];
  const node = (r: typeof rows[number]): unknown => ({ ...r, children: rows.filter((x) => x.parent_id === r.id).map(node) });
  const json = JSON.stringify({ categories: rows.filter((r) => r.parent_id == null).map(node) });
  try { await c.env.KV.put('cache:api_categories', json, { expirationTtl: 300 }); } catch { /* ignore */ }
  c.header('Cache-Control', 'public, max-age=300');
  return c.body(json, 200, { 'Content-Type': 'application/json' });
});

app.get('/api/products/:id', async (c) => {
  if (await limited(c, 'product', 120)) return tooMany(c);
  const id = parseInt(c.req.param('id'), 10);
  if (!Number.isFinite(id)) return c.json({ error: 'bad id' }, 400);
  const p = await c.env.DB.prepare(`SELECT p.id, p.title, p.description, p.specs, p.moq, p.unit, p.base_price, p.old_price, p.lead_time_days, p.sold_count, p.rating, p.rating_count, p.category_id,
      v.id AS vendor_id, v.slug, v.company_name, v.verified FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.id=? AND p.status='active' AND v.status='active' AND v.approval_status='approved'`)
    .bind(id).first<Record<string, any>>();
  if (!p) return c.json({ error: 'not found' }, 404);
  const images = (await c.env.DB.prepare('SELECT r2_key FROM product_images WHERE product_id=? ORDER BY sort, id').bind(id).all<{ r2_key: string }>()).results ?? [];
  const tiers = (await c.env.DB.prepare('SELECT min_qty, max_qty, price FROM price_tiers WHERE product_id=? ORDER BY min_qty').bind(id).all()).results ?? [];
  let specs: unknown = null;
  try { specs = p.specs ? JSON.parse(p.specs) : null; } catch { /* ignore */ }
  return c.json({
    id: p.id, title: p.title, description: p.description, specs, moq: p.moq, unit: p.unit, price_cents: p.base_price, old_price_cents: p.old_price,
    lead_time_days: p.lead_time_days, sold: p.sold_count, rating: p.rating, rating_count: p.rating_count, url: `/p/${p.id}`,
    images: images.map((i) => `/media/${i.r2_key}`), tiers, vendor: { id: p.vendor_id, name: p.company_name, url: `/${p.slug}`, verified: !!p.verified },
  });
});

app.post('/api/track', async (c) => {
  if (await limited(c, 'track', 120)) return tooMany(c);
  let b: any = {};
  try { b = JSON.parse((await c.req.text()).slice(0, 2000)); } catch { return c.json({ error: 'bad json' }, 400); }
  const ev = String(b?.event ?? '').replace(/[^a-z0-9_.:-]/gi, '').slice(0, 40);
  if (!ev) return c.json({ error: 'event required' }, 400);
  const u = c.get('user');
  try {
    c.env.ANALYTICS?.writeDataPoint({
      indexes: [ev], blobs: [ev, String(b?.path ?? '').slice(0, 200), String(b?.ref ?? '').slice(0, 200), u ? u.role : 'anon', String(c.req.raw.headers.get('cf-ipcountry') ?? '')],
      doubles: [Number(b?.value) || 1],
    });
  } catch { /* ignore */ }
  return c.json({ ok: true, stored: !!c.env.ANALYTICS }, 202);
});

app.get('/api/health/deep', async (c) => {
  const checks: Record<string, { ok: boolean; ms: number; error?: string }> = {};
  const t = async (name: string, f: () => Promise<unknown>) => {
    const s = Date.now();
    try { await f(); checks[name] = { ok: true, ms: Date.now() - s }; } catch (e) { checks[name] = { ok: false, ms: Date.now() - s, error: String(e).slice(0, 120) }; }
  };
  await t('d1', () => c.env.DB.prepare('SELECT 1').first());
  await t('kv', async () => { await c.env.KV.put('health:probe', '1', { expirationTtl: 60 }); if ((await c.env.KV.get('health:probe')) == null) throw new Error('kv read-after-write miss'); });
  await t('r2', () => c.env.MEDIA.list({ limit: 1 }));
  const ok = Object.values(checks).every((x) => x.ok);
  return c.json({ ok, checks, bindings: { ai: !!c.env.AI, vectorize: !!c.env.VECTORS, analytics: !!c.env.ANALYTICS, queue: !!c.env.EVENTS } }, ok ? 200 : 503);
});

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

// ---------------- AI Mode page ----------------
app.get('/ai', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 300);
  const user = c.get('user');
  let result: Awaited<ReturnType<typeof runSearch>> | null = null;
  let throttled = false;
  if (q) {
    if (await limited(c, 'ai', 15)) throttled = true;
    else result = await runSearch(c, q, 'ai');
  }
  const examples = ['500 pcs stainless steel water bottles under $4, ship to Germany', 'custom logo cotton t-shirts for a gym brand', 'LED strip lights 1000 units'];
  const body = html`<main class="ai-mode" style="max-width:960px;margin:0 auto;padding:16px">
    <h1>AI Mode &mdash; describe what you need</h1>
    <p>Tell us your sourcing requirement in plain words. We summarise it, find matching products and can post it as a Request for Quotation.</p>
    <form method="get" action="/ai" role="search" style="display:flex;gap:8px;flex-wrap:wrap">
      <textarea name="q" rows="3" maxlength="300" required aria-label="Your requirement" style="flex:1;min-width:240px" placeholder="e.g. ${examples[0]}">${q}</textarea>
      <button type="submit">Find with AI</button></form>
    ${!q ? html`<p>Try: ${examples.map((e) => html`<a href="/ai?q=${encodeURIComponent(e)}">${e}</a> &middot; `)}</p>` : ''}
    ${throttled ? html`<p role="alert">You are searching too fast. Please wait a moment and try again.</p>` : ''}
    ${result ? renderResult(result) : ''}</main>`;
  void raw;
  return c.html(layout({ title: 'AI Mode - B Luxury', body, user, csrf: c.get('csrf'), chrome: 'market', q }));
});

function renderResult(r: Awaited<ReturnType<typeof runSearch>>) {
  const i = r.intent!;
  return html`<section aria-live="polite">
    <h2>Understood requirement</h2>
    <ul class="ai-summary">
      <li><strong>Product:</strong> ${i.product}</li>
      <li><strong>Quantity:</strong> ${i.quantity ?? 'not specified'}</li>
      <li><strong>Target unit price:</strong> ${i.maxPriceCents ? 'up to ' + usd(i.maxPriceCents) : 'not specified'}</li>
      <li><strong>Ship to:</strong> ${i.country ?? 'not specified'}</li>
    </ul>
    <p><small>${i.viaAI ? 'Interpreted by AI' : 'AI model unavailable - used smart keyword parsing'} &middot; search engine: ${r.engine}</small></p>
    <p><a class="btn" href="${r.rfq_url}" style="display:inline-block;padding:8px 14px;background:#0a5c4c;color:#fff;border-radius:6px;text-decoration:none">Post as RFQ</a></p>
    ${r.suggestions.length ? html`<p>Also try: ${r.suggestions.map((s) => html`<a href="/ai?q=${encodeURIComponent(s)}">${s}</a> &middot; `)}</p>` : ''}
    <h2>${r.hits.length} matching products</h2>
    ${r.hits.length === 0 ? html`<p>No products matched yet. Post this as an RFQ and let suppliers quote you.</p>` : ''}
    <div class="ai-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px">
      ${r.hits.map((h) => html`<a href="/p/${h.id}" style="border:1px solid #ddd;border-radius:8px;padding:8px;text-decoration:none;color:inherit">
        ${h.image_key ? html`<img src="/media/${h.image_key}" alt="${h.title}" loading="lazy" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:6px">` : ''}
        <div>${h.title}</div><strong>${usd(h.base_price)}</strong> <small>MOQ ${h.moq} ${h.unit}</small><br><small>${h.company_name}</small></a>`)}
    </div></section>`;
}

export default app;
