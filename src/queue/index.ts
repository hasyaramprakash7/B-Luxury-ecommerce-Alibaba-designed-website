// A5 owns. Queue consumer + cron handler. At-least-once delivery => every handler is idempotent
// (claim key in event_dedupe, release it again if processing fails so the retry can run).
import type { Env, AppEvent } from '../types';
import { indexProduct } from '../ai';

const MAX_ATTEMPTS = 5;

async function claim(env: Env, key: string): Promise<boolean> {
  try {
    const r = await env.DB.prepare('INSERT OR IGNORE INTO event_dedupe (key) VALUES (?)').bind(key).run();
    return (r.meta?.changes ?? 1) > 0;
  } catch {
    return true; // table missing (migration 0002 not applied yet): process without dedupe
  }
}
async function release(env: Env, key: string) {
  try { await env.DB.prepare('DELETE FROM event_dedupe WHERE key = ?').bind(key).run(); } catch { /* ignore */ }
}

function notify(env: Env, userId: number, kind: string, body: string, link: string | null) {
  return env.DB.prepare('INSERT INTO notifications (user_id, kind, body, link) VALUES (?,?,?,?)').bind(userId, kind, body, link);
}

function track(env: Env, name: string, index: string, n = 1, extra: string[] = []) {
  try { env.ANALYTICS?.writeDataPoint({ indexes: [index.slice(0, 96)], blobs: [name, ...extra], doubles: [n] }); } catch { /* ignore */ }
}

async function onOrder(env: Env, orderId: number, status: string, created: boolean) {
  const o = await env.DB.prepare('SELECT o.id, o.buyer_id, o.total, o.status, v.user_id AS vendor_user FROM orders o JOIN vendors v ON v.id=o.vendor_id WHERE o.id=?')
    .bind(orderId).first<{ id: number; buyer_id: number; total: number; status: string; vendor_user: number }>();
  if (!o) return; // order vanished; nothing to do
  const stmts: D1PreparedStatement[] = [];
  if (created) {
    stmts.push(notify(env, o.buyer_id, 'order', `Order #${o.id} placed. We will keep you posted.`, `/orders/${o.id}`));
    stmts.push(notify(env, o.vendor_user, 'order', `New order #${o.id} received.`, '/seller/orders'));
    stmts.push(env.DB.prepare('UPDATE products SET sold_count = sold_count + COALESCE((SELECT SUM(qty) FROM order_items WHERE order_id=? AND product_id=products.id),0) WHERE id IN (SELECT product_id FROM order_items WHERE order_id=?)').bind(orderId, orderId));
  } else {
    stmts.push(notify(env, o.buyer_id, 'order', `Order #${o.id} is now ${status}.`, `/orders/${o.id}`));
    stmts.push(notify(env, o.vendor_user, 'order', `Order #${o.id} status: ${status}.`, '/seller/orders'));
  }
  await env.DB.batch(stmts);
  track(env, created ? 'order.created' : 'order.status', String(orderId), o.total / 100, [status]);
}

async function onMessage(env: Env, conversationId: number, senderId: number) {
  const c = await env.DB.prepare('SELECT c.buyer_id, v.user_id AS vendor_user, v.company_name FROM conversations c JOIN vendors v ON v.id=c.vendor_id WHERE c.id=?')
    .bind(conversationId).first<{ buyer_id: number; vendor_user: number; company_name: string }>();
  if (!c) return;
  const to = senderId === c.buyer_id ? c.vendor_user : c.buyer_id;
  if (to === senderId) return;
  const last = await env.DB.prepare('SELECT body FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 1').bind(conversationId).first<{ body: string }>();
  const preview = (last?.body ?? 'New message').slice(0, 80);
  await notify(env, to, 'message', `New message: ${preview}`, `/messages/${conversationId}`).run();
  track(env, 'message.new', String(conversationId));
}

async function onRfq(env: Env, rfqId: number) {
  const r = await env.DB.prepare('SELECT r.id, r.title, c.name AS cat, c.slug AS cslug FROM rfqs r LEFT JOIN categories c ON c.id=r.category_id WHERE r.id=?')
    .bind(rfqId).first<{ id: number; title: string; cat: string | null; cslug: string | null }>();
  if (!r) return;
  let vendors: { user_id: number }[] = [];
  if (r.cat) {
    const like = `%${r.cat.toLowerCase()}%`;
    const likeSlug = `%${(r.cslug ?? r.cat).toLowerCase()}%`;
    const res = await env.DB.prepare("SELECT user_id FROM vendors WHERE status='active' AND approval_status='approved' AND (LOWER(COALESCE(main_categories,'')) LIKE ? OR LOWER(COALESCE(main_categories,'')) LIKE ?) LIMIT 200")
      .bind(like, likeSlug).all<{ user_id: number }>();
    vendors = res.results ?? [];
  }
  if (!vendors.length) {
    const words = r.title.toLowerCase().split(/\W+/).filter((w) => w.length > 3).slice(0, 3);
    if (words.length) {
      const res = await env.DB.prepare(`SELECT DISTINCT v.user_id FROM vendors v JOIN products p ON p.vendor_id=v.id WHERE v.status='active' AND v.approval_status='approved' AND p.status='active' AND (${words.map(() => 'LOWER(p.title) LIKE ?').join(' OR ')}) LIMIT 200`)
        .bind(...words.map((w) => `%${w}%`)).all<{ user_id: number }>();
      vendors = res.results ?? [];
    }
  }
  if (!vendors.length) return;
  await env.DB.batch(vendors.map((v) => notify(env, v.user_id, 'rfq', `New RFQ matching your categories: ${r.title.slice(0, 80)}`, `/seller/rfq`)));
  track(env, 'rfq.created', String(rfqId), vendors.length);
}

async function process(env: Env, ev: AppEvent, msgId: string): Promise<string> {
  switch (ev.type) {
    case 'order.created': await onOrder(env, ev.orderId, 'pending', true); return `order.created:${ev.orderId}`;
    case 'order.status': await onOrder(env, ev.orderId, ev.status, false); return `order.status:${ev.orderId}:${ev.status}`;
    case 'message.new': await onMessage(env, ev.conversationId, ev.senderId); return `message.new:${msgId}`;
    case 'rfq.created': await onRfq(env, ev.rfqId); return `rfq.created:${ev.rfqId}`;
    case 'product.upsert': await indexProduct(env, ev.productId); return '';
    case 'user.signup':
      await notify(env, ev.userId, 'welcome', 'Welcome to B Luxury! Complete your profile to get started.', '/account').run();
      track(env, 'user.signup', String(ev.userId));
      return `user.signup:${ev.userId}`;
    default: return '';
  }
}

function dedupeKey(ev: AppEvent, msgId: string): string {
  switch (ev.type) {
    case 'order.created': return `order.created:${ev.orderId}`;
    case 'order.status': return `order.status:${ev.orderId}:${ev.status}`;
    case 'message.new': return `message.new:${msgId}`;
    case 'rfq.created': return `rfq.created:${ev.rfqId}`;
    case 'user.signup': return `user.signup:${ev.userId}`;
    default: return ''; // product.upsert is naturally idempotent
  }
}

export async function handleQueue(batch: MessageBatch<AppEvent>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    const ev = msg.body;
    const key = ev ? dedupeKey(ev, msg.id) : '';
    let claimed = false;
    try {
      if (!ev || typeof ev !== 'object' || !('type' in ev)) { msg.ack(); continue; }
      if (key) {
        claimed = await claim(env, key);
        if (!claimed) { msg.ack(); continue; } // duplicate delivery
      }
      await process(env, ev, msg.id);
      msg.ack();
    } catch (e) {
      if (claimed) await release(env, key);
      console.error('queue event failed', ev?.type, String(e));
      if (msg.attempts >= MAX_ATTEMPTS) msg.ack();
      else msg.retry({ delaySeconds: Math.min(300, 5 * 2 ** (msg.attempts - 1)) });
    }
  }
}

export async function handleScheduled(_ev: ScheduledController, env: Env): Promise<void> {
  const run = async (name: string, f: () => Promise<unknown>) => {
    try { await f(); } catch (e) { console.error('cron step failed', name, String(e)); }
  };
  await run('vendor-rating', () => env.DB.prepare(
    `UPDATE vendors SET
       rating = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews WHERE vendor_id = vendors.id), 0),
       rating_count = (SELECT COUNT(*) FROM reviews WHERE vendor_id = vendors.id)`).run());
  await run('product-rating', () => env.DB.prepare(
    `UPDATE products SET
       rating = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews WHERE product_id = products.id), 0),
       rating_count = (SELECT COUNT(*) FROM reviews WHERE product_id = products.id)`).run());
  await run('trim-page-views', () => env.DB.prepare("DELETE FROM page_views WHERE day < date('now','-90 days')").run());
  await run('trim-dedupe', () => env.DB.prepare("DELETE FROM event_dedupe WHERE created_at < datetime('now','-7 days')").run());
  await run('top-categories', async () => {
    const { results } = await env.DB.prepare(
      `SELECT c.id, c.slug, c.name, c.icon, COUNT(p.id) AS n FROM categories c
       LEFT JOIN products p ON p.category_id = c.id AND p.status='active'
       WHERE c.parent_id IS NULL GROUP BY c.id ORDER BY n DESC, c.sort LIMIT 12`).all();
    await env.KV.put('cache:top_categories', JSON.stringify(results ?? []), { expirationTtl: 60 * 60 * 36 });
  });
  track(env, 'cron.nightly', 'cron');
}
