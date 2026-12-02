// Keeps Cloudflare R2 in step with the database: when a photo, logo or banner stops being used
// (product edited or deleted, logo/banner replaced, homepage banner replaced) its file is removed
// from R2 too. A nightly sweep also removes uploads that were never saved into any form.
import type { Env } from '../types';

/** Only files people upload are ever deleted, never seeded or system files. */
const OWNED = /^(vendors\/\d+|admin\/\d+)\/[A-Za-z0-9._-]+$/;

async function inUse(env: Env, key: string): Promise<boolean> {
  const db = env.DB;
  const hit = await db.prepare(
    `SELECT 1 FROM product_images WHERE r2_key = ?1
     UNION ALL SELECT 1 FROM vendors WHERE logo_key = ?1 OR banner_key = ?1 LIMIT 1`).bind(key).first();
  if (hit) return true;
  try {
    const hero = JSON.parse((await env.KV.get('site:hero')) ?? '{}') as { key?: string };
    if (hero.key === key) return true;
  } catch { /* no banner */ }
  return false;
}

/** Delete the given keys from R2 when nothing references them any more. Never throws. */
export async function purgeUnused(env: Env, keys: (string | null | undefined)[]): Promise<number> {
  const uniq = [...new Set(keys.filter((k): k is string => !!k && OWNED.test(k)))];
  const gone: string[] = [];
  for (const k of uniq) {
    try { if (!(await inUse(env, k))) gone.push(k); } catch { /* keep on doubt */ }
  }
  if (gone.length) { try { await env.MEDIA.delete(gone); } catch { return 0; } }
  return gone.length;
}

/** Nightly: remove uploaded files older than a day that were never saved into a product, store or banner. */
export async function sweepOrphans(env: Env, maxDelete = 500): Promise<number> {
  const dayAgo = Date.now() - 24 * 3600 * 1000;
  let deleted = 0;
  for (const prefix of ['vendors/', 'admin/']) {
    let cursor: string | undefined;
    do {
      const page = await env.MEDIA.list({ prefix, cursor, limit: 500 });
      const old = page.objects.filter((o) => OWNED.test(o.key) && o.uploaded.getTime() < dayAgo).map((o) => o.key);
      if (old.length) deleted += await purgeUnused(env, old);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor && deleted < maxDelete);
  }
  return deleted;
}
