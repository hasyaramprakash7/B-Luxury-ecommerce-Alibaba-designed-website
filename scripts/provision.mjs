// Provision Cloudflare resources through wrangler and patch real ids into wrangler.jsonc. Idempotent.
// Usage: node scripts/provision.mjs [--dry-run]
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfgPath = join(root, 'wrangler.jsonc');
const dry = process.argv.includes('--dry-run');
const NAMES = { d1: 'bluxury-db', r2: 'bluxury-media', kv: 'bluxury-kv', queue: 'bluxury-events' };

function wrangler(args) {
  const r = spawnSync('npx', ['wrangler', ...args], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
  return { code: r.status ?? 1, out: (r.stdout || '') + (r.stderr || '') };
}
const log = (m) => console.log('[provision] ' + m);

/** Extract the first JSON array/object from CLI output that may contain banners/noise. */
function parseJson(text) {
  for (const [open, close] of [['[', ']'], ['{', '}']]) {
    const a = text.indexOf(open), b = text.lastIndexOf(close);
    if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)); } catch { /* try next */ } }
  }
  return null;
}
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const HEX32 = /\b[0-9a-f]{32}\b/i;

function findD1() {
  const list = parseJson(wrangler(['d1', 'list', '--json']).out);
  const hit = Array.isArray(list) ? list.find((d) => d.name === NAMES.d1) : null;
  return hit ? (hit.uuid || hit.id) : null;
}
function ensureD1() {
  let id = findD1();
  if (id) { log(`D1 ${NAMES.d1} exists (${id})`); return id; }
  log(`creating D1 ${NAMES.d1}`);
  const r = wrangler(['d1', 'create', NAMES.d1]);
  id = (r.out.match(UUID) || [])[0] || findD1();
  if (!id) throw new Error('could not determine D1 id:\n' + r.out);
  return id;
}
function findKV() {
  const list = parseJson(wrangler(['kv', 'namespace', 'list']).out);
  const hit = Array.isArray(list) ? list.find((n) => n.title === NAMES.kv || n.title === `bluxury-ecommerce-website-${NAMES.kv}`) : null;
  return hit ? hit.id : null;
}
function ensureKV() {
  let id = findKV();
  if (id) { log(`KV ${NAMES.kv} exists (${id})`); return id; }
  log(`creating KV ${NAMES.kv}`);
  const r = wrangler(['kv', 'namespace', 'create', NAMES.kv]);
  id = (r.out.match(/"?id"?\s*[:=]\s*"([0-9a-f]{32})"/i) || [])[1] || (r.out.match(HEX32) || [])[0] || findKV();
  if (!id) throw new Error('could not determine KV id:\n' + r.out);
  return id;
}
function ensureSimple(label, args, name) {
  const r = wrangler(args);
  if (r.code === 0) log(`${label} ${name} created`);
  else if (/already exists|already taken|10004|10057|11009/i.test(r.out)) log(`${label} ${name} already exists`);
  else throw new Error(`${label} create failed:\n${r.out}`);
}

function patch(text, d1, kv) {
  let t = text;
  const re1 = /("database_name"\s*:\s*"bluxury-db"\s*,\s*"database_id"\s*:\s*")[^"]*(")/;
  const re2 = /("binding"\s*:\s*"KV"\s*,\s*"id"\s*:\s*")[^"]*(")/;
  if (!re1.test(t) || !re2.test(t)) throw new Error('wrangler.jsonc layout not recognised; patch ids manually');
  t = t.replace(re1, `$1${d1}$2`).replace(re2, `$1${kv}$2`);
  return t;
}

try {
  if (dry) {
    const d1 = '11111111-2222-3333-4444-555555555555', kv = 'a'.repeat(32);
    const out = patch(readFileSync(cfgPath, 'utf8'), d1, kv);
    console.log(out.includes(d1) && out.includes(kv) ? 'dry-run OK (patch regexes match)' : 'dry-run FAILED');
    process.exit(out.includes(d1) ? 0 : 1);
  }
  const d1 = ensureD1();
  ensureSimple('R2 bucket', ['r2', 'bucket', 'create', NAMES.r2], NAMES.r2);
  const kv = ensureKV();
  ensureSimple('Queue', ['queues', 'create', NAMES.queue], NAMES.queue);
  writeFileSync(cfgPath, patch(readFileSync(cfgPath, 'utf8'), d1, kv));
  log(`patched wrangler.jsonc (d1=${d1}, kv=${kv})`);
  log('Optional: npx wrangler vectorize create bluxury-products --dimensions=768 --metric=cosine, then add a "vectorize" binding VECTORS.');
} catch (e) {
  console.error('[provision] FAILED: ' + e.message);
  process.exit(1);
}
