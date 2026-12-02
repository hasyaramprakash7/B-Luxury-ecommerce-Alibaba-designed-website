// A4 owns. One InventoryDO per product id. Serialises stock reservation so concurrent orders cannot oversell.
// D1 products.stock stays the source of truth; every mutation is a guarded UPDATE executed inside this DO's mutex.
import type { Env } from '../types';

export class InventoryDO implements DurableObject {
  private sql: SqlStorage;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(state: DurableObjectState, private env: Env) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reservations (
      ref TEXT PRIMARY KEY, product_id INTEGER NOT NULL, qty INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'reserved', created_at INTEGER NOT NULL)`);
  }

  fetch(req: Request): Promise<Response> {
    const run = this.chain.then(() => this.handle(req));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async handle(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    const b: any = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const db = this.env.DB;
    if (path === '/stock') {
      const pid = Number(new URL(req.url).searchParams.get('product_id'));
      const r = await db.prepare('SELECT stock FROM products WHERE id = ?').bind(pid).first<{ stock: number }>();
      return json({ stock: r?.stock ?? 0 });
    }
    const ref = String(b.ref ?? '');
    if (!ref) return json({ ok: false, error: 'ref required' }, 400);
    const existing = this.sql.exec('SELECT * FROM reservations WHERE ref = ?', ref).toArray()[0] as any;
    if (path === '/reserve') {
      const pid = Number(b.product_id), qty = Number(b.qty);
      if (!Number.isInteger(pid) || !Number.isInteger(qty) || qty < 1) return json({ ok: false, error: 'invalid' }, 400);
      if (existing) return json({ ok: existing.status !== 'released', idempotent: true });
      const res = await db.prepare("UPDATE products SET stock = stock - ?1 WHERE id = ?2 AND stock >= ?1 AND status = 'active'").bind(qty, pid).run();
      if (!res.meta.changes) {
        const r = await db.prepare('SELECT stock FROM products WHERE id = ?').bind(pid).first<{ stock: number }>();
        return json({ ok: false, available: r?.stock ?? 0 });
      }
      this.sql.exec('INSERT INTO reservations (ref, product_id, qty, created_at) VALUES (?, ?, ?, ?)', ref, pid, qty, Date.now());
      return json({ ok: true });
    }
    if (path === '/release') {
      if (!existing || existing.status === 'released') return json({ ok: true, released: false });
      await db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').bind(existing.qty, existing.product_id).run();
      this.sql.exec("UPDATE reservations SET status = 'released' WHERE ref = ?", ref);
      return json({ ok: true, released: true });
    }
    if (path === '/commit') {
      if (existing && existing.status === 'reserved') this.sql.exec("UPDATE reservations SET status = 'committed' WHERE ref = ?", ref);
      return json({ ok: !!existing });
    }
    return json({ error: 'not found' }, 404);
  }
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
