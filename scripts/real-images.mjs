// Replace generated SVG product images with real royalty-free Pexels photos (Pexels licence: free for commercial use, no attribution required).
// Usage: node scripts/real-images.mjs [--remote] [--persist-to .wrangler/state]
// Reads seed/photos.json (category slug -> Pexels photo ids), downloads to seed/photos/ (gitignored), uploads to R2 and rewrites product_images.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const REMOTE = args.includes('--remote');
const PERSIST = args.includes('--persist-to') ? args[args.indexOf('--persist-to') + 1] : '.wrangler/state';
const where = REMOTE ? ['--remote'] : ['--local', '--persist-to', PERSIST];
const DB = 'bluxury-db', BUCKET = 'bluxury-media', PER_PRODUCT = 3;
const OUT = join(ROOT, 'seed', 'photos'); mkdirSync(OUT, { recursive: true });

function wrangler(a) {
  const r = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), ...a], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`wrangler ${a.join(' ')} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

const photos = JSON.parse(readFileSync(join(ROOT, 'seed', 'photos.json'), 'utf8'));

// products + their category slug
const raw = wrangler(['d1', 'execute', DB, ...where, '--json', '--command',
  'SELECT p.id, p.vendor_id AS vid, c.slug AS slug FROM products p JOIN categories c ON c.id = p.category_id ORDER BY p.id']);
const rows = JSON.parse(raw.slice(raw.indexOf('[')))[0].results;
console.log(`${rows.length} products`);

const seen = {}; const picks = [];
for (const p of rows) {
  const pool = photos[p.slug]; if (!pool) { console.warn('no photos for', p.slug); continue; }
  const n = (seen[p.slug] = (seen[p.slug] ?? -1) + 1);
  const ids = Array.from({ length: PER_PRODUCT }, (_, k) => pool[(n * 2 + k) % pool.length]);
  picks.push({ ...p, ids: [...new Set(ids)] });
}

// download unique ids
const uniq = [...new Set(picks.flatMap((p) => p.ids))];
console.log(`downloading ${uniq.length} photos`);
for (const id of uniq) {
  const f = join(OUT, `${id}.jpg`); if (existsSync(f)) continue;
  const res = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=900&h=900&fit=crop`);
  if (!res.ok) { console.warn('skip', id, res.status); continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf[0] !== 0xff || buf[1] !== 0xd8) { console.warn('not jpeg', id); continue; }
  writeFileSync(f, buf);
}

// manifest + SQL
const manifest = []; const sql = ['PRAGMA foreign_keys = ON;'];
for (const p of picks) {
  const ids = p.ids.filter((id) => existsSync(join(OUT, `${id}.jpg`)));
  if (!ids.length) continue;
  sql.push(`DELETE FROM product_images WHERE product_id = ${p.id};`);
  ids.forEach((id, k) => {
    const key = `vendors/${p.vid}/p${p.id}-${k + 1}.jpg`;
    manifest.push({ key, file: join(OUT, `${id}.jpg`) });
    sql.push(`INSERT INTO product_images (product_id, r2_key, sort) VALUES (${p.id}, '${key}', ${k});`);
  });
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
writeFileSync(join(OUT, 'images.sql'), sql.join('\n'));
console.log(`uploading ${manifest.length} objects`);
wrangler(['r2', 'bulk', 'put', BUCKET, '--filename', join(OUT, 'manifest.json'), '--content-type', 'image/jpeg',
  '--cache-control', 'public, max-age=31536000', ...where, '-y']);
wrangler(['d1', 'execute', DB, ...where, '--file', join(OUT, 'images.sql'), ...(REMOTE ? ['-y'] : [])]);
console.log('done');
