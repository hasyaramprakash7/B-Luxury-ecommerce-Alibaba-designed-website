// A5 owns. Workers AI + Vectorize helpers. Every function degrades gracefully (returns null / fallback).
import type { Env } from '../types';

export const EMBED_MODEL = '@cf/baai/bge-base-en-v1.5';
export const LLM_MODEL = '@cf/meta/llama-3.1-8b-instruct';

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('ai timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export async function embed(env: Env, text: string): Promise<number[] | null> {
  if (!env.AI) return null;
  try {
    const r = (await withTimeout(env.AI.run(EMBED_MODEL as any, { text: [text.slice(0, 2000)] } as any), 8000)) as any;
    const v = r?.data?.[0];
    return Array.isArray(v) ? v : null;
  } catch { return null; }
}

async function chat(env: Env, system: string, user: string, maxTokens = 300): Promise<string | null> {
  if (!env.AI) return null;
  try {
    const r = (await withTimeout(env.AI.run(LLM_MODEL as any, {
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      max_tokens: maxTokens,
    } as any), 15000)) as any;
    const t = typeof r === 'string' ? r : r?.response;
    return typeof t === 'string' && t.trim() ? t.trim() : null;
  } catch { return null; }
}

export async function generateDescription(env: Env, o: { title: string; category?: string; keywords?: string }): Promise<string | null> {
  return chat(env,
    'You write concise, factual B2B product descriptions for a wholesale marketplace. 80-120 words, plain text, no markdown, no invented certifications.',
    `Product: ${o.title}\nCategory: ${o.category || 'n/a'}\nKeywords: ${o.keywords || 'n/a'}`, 350);
}

export async function suggestQueries(env: Env, q: string): Promise<string[] | null> {
  const t = await chat(env, 'Suggest 5 short alternative wholesale search queries, one per line, no numbering, no extra text.', q, 120);
  if (!t) return null;
  const out = t.split('\n').map((s) => s.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 5);
  return out.length ? out : null;
}

export interface Intent {
  product: string; quantity: number | null; maxPriceCents: number | null;
  country: string | null; keywords: string[]; viaAI: boolean;
}

const STOP = new Set(['i', 'we', 'need', 'want', 'looking', 'for', 'a', 'an', 'the', 'of', 'to', 'in', 'from', 'and', 'with', 'some', 'pcs', 'pieces', 'units', 'get', 'buy', 'that', 'are', 'is', 'my', 'our', 'please', 'find', 'me', 'under', 'below', 'max', 'around', 'about', 'at', 'each', 'per', 'by', 'on', 'sets', 'pairs']);

export function heuristicIntent(q: string): Intent {
  const qty = q.match(/(\d[\d,]*)\s*(?:pcs|pieces|units|sets|pairs)\b/i) || q.match(/\b(?:qty|quantity|moq)\s*:?\s*(\d[\d,]*)/i);
  const price = q.match(/(?:under|below|max|up to|at most)\s*\$?\s*(\d+(?:\.\d+)?)/i) || q.match(/\$\s*(\d+(?:\.\d+)?)/);
  const country = q.match(/\b(?:ship(?:ping)? to|deliver(?:ed)? to|to)\s+([A-Z][a-zA-Z]+(?: [A-Z][a-zA-Z]+)?)/);
  const words = q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return {
    product: words.slice(0, 5).join(' ') || q.trim(),
    quantity: qty ? parseInt(qty[1].replace(/,/g, ''), 10) : null,
    maxPriceCents: price ? Math.round(parseFloat(price[1]) * 100) : null,
    country: country ? country[1] : null,
    keywords: words.slice(0, 8),
    viaAI: false,
  };
}

export async function understandQuery(env: Env, q: string): Promise<Intent> {
  const base = heuristicIntent(q);
  const t = await chat(env,
    'Extract a sourcing requirement. Reply with ONLY compact JSON: {"product":string,"quantity":number|null,"max_unit_price_usd":number|null,"country":string|null,"keywords":string[]}',
    q, 160);
  if (!t) return base;
  try {
    const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    return {
      product: typeof j.product === 'string' && j.product ? j.product.slice(0, 120) : base.product,
      quantity: Number.isFinite(j.quantity) ? Math.round(j.quantity) : base.quantity,
      maxPriceCents: Number.isFinite(j.max_unit_price_usd) ? Math.round(j.max_unit_price_usd * 100) : base.maxPriceCents,
      country: typeof j.country === 'string' ? j.country.slice(0, 60) : base.country,
      keywords: Array.isArray(j.keywords) ? j.keywords.filter((x: unknown) => typeof x === 'string').slice(0, 8) : base.keywords,
      viaAI: true,
    };
  } catch { return base; }
}

export interface ProductHit {
  id: number; title: string; base_price: number; moq: number; unit: string; vendor_id: number;
  company_name: string; slug: string; image_key: string | null;
}

const HIT_SQL = `SELECT p.id, p.title, p.base_price, p.moq, p.unit, p.vendor_id, v.company_name, v.slug,
  (SELECT r2_key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
  FROM products p JOIN vendors v ON v.id = p.vendor_id`;

export async function keywordSearch(env: Env, q: string, k = 12, maxPriceCents?: number | null): Promise<ProductHit[]> {
  const terms = q.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).slice(0, 6);
  if (!terms.length) return [];
  const conds = terms.map(() => "(LOWER(p.title) LIKE ? OR LOWER(COALESCE(p.description,'')) LIKE ?)");
  const rank = terms.map(() => '(CASE WHEN LOWER(p.title) LIKE ? THEN 3 ELSE 0 END)').join(' + ');
  const binds: unknown[] = [];
  for (const t of terms) binds.push(`%${t}%`, `%${t}%`);
  for (const t of terms) binds.push(`%${t}%`);
  let sql = `${HIT_SQL} WHERE p.status='active' AND v.status='active' AND v.approval_status='approved' AND (${conds.join(' OR ')})`;
  if (maxPriceCents) { sql += ' AND p.base_price <= ?'; binds.push(maxPriceCents); }
  sql += ` ORDER BY (${rank}) DESC, p.sold_count DESC LIMIT ?`;
  binds.push(k);
  // binds order: conds binds, [price], rank binds — fix ordering by rebuilding
  const ordered: unknown[] = [];
  for (const t of terms) ordered.push(`%${t}%`, `%${t}%`);
  if (maxPriceCents) ordered.push(maxPriceCents);
  for (const t of terms) ordered.push(`%${t}%`);
  ordered.push(k);
  const { results } = await env.DB.prepare(sql).bind(...ordered).all<ProductHit>();
  return results ?? [];
}

/** Vectorize semantic search; falls back to keyword ranking when unbound/unavailable/empty. */
export async function semanticSearch(env: Env, q: string, k = 12): Promise<{ hits: ProductHit[]; engine: 'vectorize' | 'keyword' }> {
  if (env.VECTORS) {
    try {
      const v = await embed(env, q);
      if (v) {
        const res = await withTimeout(env.VECTORS.query(v, { topK: k }), 6000);
        const ids = (res.matches ?? []).map((m) => parseInt(String(m.id).replace(/^p/, ''), 10)).filter(Number.isFinite);
        if (ids.length) {
          const { results } = await env.DB.prepare(`${HIT_SQL} WHERE p.status='active' AND v.status='active' AND v.approval_status='approved' AND p.id IN (${ids.map(() => '?').join(',')})`)
            .bind(...ids).all<ProductHit>();
          const byId = new Map((results ?? []).map((r) => [r.id, r]));
          const hits = ids.map((id) => byId.get(id)).filter(Boolean) as ProductHit[];
          if (hits.length) return { hits, engine: 'vectorize' };
        }
      }
    } catch { /* fall through */ }
  }
  return { hits: await keywordSearch(env, q, k), engine: 'keyword' };
}

export async function indexProduct(env: Env, productId: number): Promise<'indexed' | 'removed' | 'skipped'> {
  if (!env.VECTORS) return 'skipped';
  const p = await env.DB.prepare(`SELECT p.id, p.title, p.description, p.status, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?`)
    .bind(productId).first<{ id: number; title: string; description: string | null; status: string; category: string | null }>();
  if (!p || p.status !== 'active') { await env.VECTORS.deleteByIds([`p${productId}`]); return 'removed'; }
  const v = await embed(env, `${p.title}. ${p.category ?? ''}. ${p.description ?? ''}`);
  if (!v) throw new Error('embedding unavailable');
  await env.VECTORS.upsert([{ id: `p${p.id}`, values: v, metadata: { title: p.title } }]);
  return 'indexed';
}
