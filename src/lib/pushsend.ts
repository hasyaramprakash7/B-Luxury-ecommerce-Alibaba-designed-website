// Sends a notification as Web Push to every device the user subscribed (phone apps, vendor apps, browsers),
// so it arrives even when the app is closed. Dead subscriptions (404/410) are removed.
import type { Env } from '../types';
import { sendPush, type PushKeys } from './webpush';

export interface Note { kind: string; body: string; link?: string | null }

const TITLES: Record<string, string> = { message: 'New message', order: 'Order update', rfq: 'Quotation', approval: 'Approval' };
const SHARED = /^\/(messages|orders?|rfq|account|notifications|cart|checkout|wishlist)(\/|$|\?)/;

export function pushKeys(env: Env): PushKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'https://bluxury-ecommerce-website.hasya7893828468.workers.dev' };
}

export async function pushToDevices(env: Env, userId: number, note: Note): Promise<number> {
  const keys = pushKeys(env);
  if (!keys || !userId) return 0;
  const { results } = await env.DB.prepare('SELECT id, endpoint, p256dh, auth, scope, app_name FROM push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 20')
    .bind(userId).all<{ id: number; endpoint: string; p256dh: string; auth: string; scope: string; app_name: string | null }>();
  let sent = 0;
  await Promise.all((results ?? []).map(async (s) => {
    // inside a vendor app the alert opens that app's own page
    const slug = /^\/([a-z0-9][a-z0-9-]*)\/$/.exec(s.scope)?.[1];
    const link = note.link || '/';
    const url = slug && SHARED.test(link) ? `/${slug}/x${link}` : slug && link === '/' ? `/${slug}/` : link;
    const kind = (note.kind || '').split('.')[0];
    const data = {
      title: `${s.app_name || 'B Luxury'}: ${TITLES[kind] || 'Notification'}`,
      body: note.body, url, tag: `${kind}:${note.link || ''}`,
      icon: slug ? `/${slug}/icons/192.png` : '/icons/shopper-192.png',
    };
    try {
      const st = await sendPush(s, data, keys, { topic: kind });
      if (st === 404 || st === 410) await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(s.id).run();
      else if (st >= 200 && st < 300) { sent++; await env.DB.prepare("UPDATE push_subscriptions SET last_ok_at = datetime('now') WHERE id = ?").bind(s.id).run(); }
      else console.warn('push rejected', st, new URL(s.endpoint).host);
    } catch (e) { console.warn('push failed', String(e)); }
  }));
  return sent;
}
