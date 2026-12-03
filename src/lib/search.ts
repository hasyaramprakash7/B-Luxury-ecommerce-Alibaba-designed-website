// Word search for products, used by the marketplace search, store search and the search-as-you-type box.
// A query is split into words (small words dropped, plurals folded: "watches" -> "watch"). Results come in tiers:
//   level 0: products containing every word
//   level 1: products containing any word, best matches first             (only when level 0 finds nothing)
//   level 2: spelling slack: a title word within 1 letter of a search word (2 for long words): a wrong, missing,
//            extra or swapped letter ("wacth", "lether", "sunglases")     (only when level 1 finds nothing)
// so a search brings the closest similar products instead of "no results".
// Text searched: title, description, store name and category name. Title hits rank highest.
import { PRODUCT_VISIBLE } from '../views/ui';

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'for', 'of', 'with', 'in', 'on', 'to', 'by', 'at', 'from', 'my', 'your', 'is', 'are', 'me', 'we', 'buy', 'need', 'want', 'some', 'any']);

function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Search words of a query: lowercase, punctuation removed, small words dropped, plurals folded, at most 6. */
export function searchWords(q: string): string[] {
  const out: string[] = [];
  for (const raw of q.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    const w = stem(raw);
    if (!out.includes(w)) out.push(w);
    if (out.length === 6) break;
  }
  return out;
}

const esc = (s: string) => s.replace(/[\\%_]/g, '\\$&');
/** Everything a product can be found by. Needs `p` = products and `v` = vendors in the query. */
export const HAYSTACK = `(p.title || ' ' || COALESCE(p.description,'') || ' ' || v.company_name || ' ' || COALESCE((SELECT cc.name FROM categories cc WHERE cc.id=p.category_id),''))`;

export interface TextMatch { where: string; params: unknown[]; score: string; scoreParams: unknown[]; level: 0 | 1 | 2 }

/** SQL condition plus a relevance score (higher is better) for level 0 (all words) or 1 (any word). */
export function textMatch(words: string[], level: 0 | 1): TextMatch {
  const where = '(' + words.map(() => `${HAYSTACK} LIKE ? ESCAPE '\\'`).join(level === 0 ? ' AND ' : ' OR ') + ')';
  const params = words.map((w) => '%' + esc(w) + '%');
  // title starting with the word: 4, word in title: 3, anywhere else: 1
  const score = '(' + words.map(() => `(CASE WHEN p.title LIKE ? ESCAPE '\\' THEN 4 WHEN p.title LIKE ? ESCAPE '\\' THEN 3 WHEN ${HAYSTACK} LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END)`).join(' + ') + ')';
  const scoreParams = words.flatMap((w) => [esc(w) + '%', '%' + esc(w) + '%', '%' + esc(w) + '%']);
  return { where, params, score, scoreParams, level };
}

/** True when `a` and `b` differ by at most `max` letters (wrong, missing, extra, or two letters swapped). */
export function near(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      cur.push(d); if (d < low) low = d;
    }
    if (low > max) return false;
    prev2 = prev; prev = cur;
  }
  return prev[b.length] <= max;
}

// product titles per scope (all stores, or one store), kept for a minute in the Worker's memory
const titleCache = new Map<string, { at: number; rows: { id: number; words: string[] }[] }>();
async function titles(db: D1Database, vendorId?: number): Promise<{ id: number; words: string[] }[]> {
  const key = vendorId ? 'v' + vendorId : 'all', hit = titleCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.rows;
  const r = await db.prepare(`SELECT p.id, p.title FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE ${vendorId ? "p.vendor_id=? AND p.status='active'" : PRODUCT_VISIBLE} ORDER BY p.sold_count DESC LIMIT 3000`)
    .bind(...(vendorId ? [vendorId] : [])).all<{ id: number; title: string }>();
  const rows = r.results.map((x) => ({ id: x.id, words: [...new Set(x.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2).map(stem))] }));
  if (titleCache.size > 200) titleCache.clear();
  titleCache.set(key, { at: Date.now(), rows });
  return rows;
}

/** Level 2: products whose title has a word spelled close to a search word. Null when nothing is close. */
export async function typoMatch(db: D1Database, words: string[], vendorId?: number): Promise<TextMatch | null> {
  const ws = words.filter((w) => w.length >= 3);
  if (!ws.length) return null;
  const scored: { id: number; s: number }[] = [];
  for (const t of await titles(db, vendorId)) {
    let s = 0;
    for (const w of ws) {
      const max = w.length >= 7 ? 2 : 1;
      if (t.words.some((tw) => tw.startsWith(w))) s += 3;
      else if (t.words.some((tw) => near(w, tw, max) || (tw.length > w.length && near(w, tw.slice(0, w.length), max)))) s += 2;
    }
    if (s) scored.push({ id: t.id, s });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => b.s - a.s);
  const ids = JSON.stringify(scored.slice(0, 300).map((x) => x.id));
  return { where: `p.id IN (SELECT value FROM json_each(?))`, params: [ids], score: `(0 - (SELECT key FROM json_each(?) WHERE value=p.id))`, scoreParams: [ids], level: 2 };
}

/** Picks the first level that finds something. `count` runs the caller's COUNT query with the match added. */
export async function bestMatch(db: D1Database, words: string[], count: (m: TextMatch) => Promise<number>, vendorId?: number): Promise<{ match: TextMatch; total: number }> {
  let last: TextMatch = textMatch(words, 0);
  let total = await count(last);
  if (total) return { match: last, total };
  if (words.length > 1) { last = textMatch(words, 1); total = await count(last); if (total) return { match: last, total }; }
  const t = await typoMatch(db, words, vendorId);
  if (t) { last = t; total = await count(t); }
  return { match: last, total };
}
