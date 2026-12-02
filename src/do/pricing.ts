// A4: server-side cart pricing. Never trusts client prices; tiers + MOQ come from D1.
export interface Tier { min_qty: number; max_qty: number | null; price: number }
export interface StoredLine { key: string; product_id: number; qty: number; variants: Record<string, string> }
export interface PricedItem {
  key: string; product_id: number; title: string; image_key: string | null; unit: string; moq: number;
  qty: number; unit_price: number; line_total: number; variants: Record<string, string>;
  stock: number; lead_time_days: number; tiers: Tier[]; issues: string[];
}
export interface CartGroup {
  vendor: { id: number; slug: string; company_name: string; verified: number; trade_assurance: number };
  items: PricedItem[]; subtotal: number; units: number; ok: boolean;
}

export function tierPrice(tiers: Tier[], base: number, qty: number): number {
  if (!tiers.length) return base;
  const sorted = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  let price = sorted[0].price;
  for (const t of sorted) if (qty >= t.min_qty) price = t.price;
  return price;
}

export async function priceLines(db: D1Database, lines: StoredLine[]): Promise<CartGroup[]> {
  if (!lines.length) return [];
  const ids = [...new Set(lines.map((l) => l.product_id))];
  const ph = ids.map(() => '?').join(',');
  const prods = (await db.prepare(
    `SELECT p.id, p.title, p.moq, p.unit, p.base_price, p.stock, p.status, p.lead_time_days, p.vendor_id,
            v.slug AS vslug, v.company_name, v.verified, v.trade_assurance, v.status AS vstatus,
            (SELECT r2_key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
       FROM products p JOIN vendors v ON v.id = p.vendor_id WHERE p.id IN (${ph})`).bind(...ids).all<any>()).results;
  const tierRows = (await db.prepare(
    `SELECT product_id, min_qty, max_qty, price FROM price_tiers WHERE product_id IN (${ph}) ORDER BY product_id, min_qty`).bind(...ids).all<any>()).results;
  const pmap = new Map<number, any>(prods.map((p) => [p.id, p]));
  const tmap = new Map<number, Tier[]>();
  for (const t of tierRows) { const a = tmap.get(t.product_id) ?? []; a.push({ min_qty: t.min_qty, max_qty: t.max_qty, price: t.price }); tmap.set(t.product_id, a); }
  const groups = new Map<number, CartGroup>();
  for (const l of lines) {
    const p = pmap.get(l.product_id);
    if (!p) continue;
    const issues: string[] = [];
    const tiers = tmap.get(p.id) ?? [];
    const available = p.status === 'active' && p.vstatus === 'active';
    if (!available) issues.push('This product is no longer available.');
    if (l.qty < p.moq) issues.push(`Minimum order is ${p.moq} ${p.unit}${p.moq > 1 ? 's' : ''}.`);
    if (available && l.qty > p.stock) issues.push(`Only ${p.stock} in stock.`);
    const unit_price = tierPrice(tiers, p.base_price, l.qty);
    const item: PricedItem = {
      key: l.key, product_id: p.id, title: p.title, image_key: p.image_key, unit: p.unit, moq: p.moq, qty: l.qty,
      unit_price, line_total: unit_price * l.qty, variants: l.variants, stock: p.stock, lead_time_days: p.lead_time_days ?? 7, tiers, issues,
    };
    let g = groups.get(p.vendor_id);
    if (!g) {
      g = { vendor: { id: p.vendor_id, slug: p.vslug, company_name: p.company_name, verified: p.verified, trade_assurance: p.trade_assurance }, items: [], subtotal: 0, units: 0, ok: true };
      groups.set(p.vendor_id, g);
    }
    g.items.push(item);
    g.subtotal += item.line_total;
    g.units += item.qty;
    if (issues.length) g.ok = false;
  }
  return [...groups.values()];
}
