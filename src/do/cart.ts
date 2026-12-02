// A4 owns. Per-user (or anonymous cookie) cart Durable Object, SQLite-backed.
// The DO stores only product_id/qty/variants; prices are always recomputed from D1 in /priced.
import type { Env } from '../types';
import { priceLines, type StoredLine } from './pricing';

const MAX_LINES = 100;
const MAX_QTY = 1_000_000;

export class CartDO implements DurableObject {
  private sql: SqlStorage;
  constructor(private state: DurableObjectState, private env: Env) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS lines (
      key TEXT PRIMARY KEY, product_id INTEGER NOT NULL, qty INTEGER NOT NULL,
      variants TEXT NOT NULL DEFAULT '{}', added_at INTEGER NOT NULL)`);
  }

  private lines(): StoredLine[] {
    return this.sql.exec('SELECT key, product_id, qty, variants FROM lines ORDER BY added_at, key').toArray()
      .map((r: any) => ({ key: r.key, product_id: r.product_id, qty: r.qty, variants: safeJson(r.variants) }));
  }
  private count(): number { return (this.sql.exec('SELECT COUNT(*) AS n FROM lines').one() as any).n; }

  private upsert(product_id: number, qty: number, variants: Record<string, string>, additive: boolean) {
    const key = lineKey(product_id, variants);
    const row = this.sql.exec('SELECT qty FROM lines WHERE key = ?', key).toArray()[0] as any;
    if (!row && this.count() >= MAX_LINES) return;
    const next = Math.min(MAX_QTY, (additive && row ? row.qty : 0) + qty);
    if (row) this.sql.exec('UPDATE lines SET qty = ? WHERE key = ?', next, key);
    else this.sql.exec('INSERT INTO lines (key, product_id, qty, variants, added_at) VALUES (?, ?, ?, ?, ?)', key, product_id, next, JSON.stringify(variants), Date.now());
  }

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    const body: any = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    switch (path) {
      case '/lines': return json({ lines: this.lines() });
      case '/count': return json({ count: (this.sql.exec('SELECT COALESCE(SUM(qty),0) AS n FROM lines').one() as any).n, lines: this.count() });
      case '/priced': return json({ groups: await priceLines(this.env.DB, this.lines()) });
      case '/add': {
        const pid = int(body.product_id, 1, 1e12), qty = int(body.qty, 1, MAX_QTY);
        if (!pid || !qty) return json({ error: 'invalid' }, 400);
        this.upsert(pid, qty, cleanVariants(body.variants), true);
        return json({ lines: this.lines() });
      }
      case '/set': {
        const qty = int(body.qty, 0, MAX_QTY);
        if (qty == null || typeof body.key !== 'string') return json({ error: 'invalid' }, 400);
        if (qty === 0) this.sql.exec('DELETE FROM lines WHERE key = ?', body.key);
        else this.sql.exec('UPDATE lines SET qty = ? WHERE key = ?', qty, body.key);
        return json({ lines: this.lines() });
      }
      case '/remove': this.sql.exec('DELETE FROM lines WHERE key = ?', String(body.key ?? '')); return json({ lines: this.lines() });
      case '/clear': {
        const ids: number[] | undefined = Array.isArray(body.product_ids) ? body.product_ids.map(Number).filter(Number.isInteger) : undefined;
        if (ids) for (const id of ids) this.sql.exec('DELETE FROM lines WHERE product_id = ?', id);
        else this.sql.exec('DELETE FROM lines');
        return json({ lines: this.lines() });
      }
      case '/merge': {
        const src: StoredLine[] = Array.isArray(body.lines) ? body.lines : [];
        for (const l of src) {
          const pid = int(l.product_id, 1, 1e12), qty = int(l.qty, 1, MAX_QTY);
          if (pid && qty) this.upsert(pid, qty, cleanVariants(l.variants), true);
        }
        return json({ lines: this.lines() });
      }
    }
    return json({ error: 'not found' }, 404);
  }
}

export function lineKey(productId: number, variants: Record<string, string>): string {
  const sorted = Object.keys(variants).sort().map((k) => [k, variants[k]]);
  return productId + ':' + JSON.stringify(sorted);
}
function cleanVariants(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 10)) {
      if (typeof val === 'string' || typeof val === 'number') out[String(k).slice(0, 40)] = String(val).slice(0, 80);
    }
  }
  return out;
}
function safeJson(s: string): Record<string, string> { try { return JSON.parse(s) ?? {}; } catch { return {}; } }
function int(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
