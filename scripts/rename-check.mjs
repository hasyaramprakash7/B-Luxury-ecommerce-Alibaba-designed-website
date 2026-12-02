// Brand/rename guard: fails if third-party brand strings or unprovisioned placeholder ids leak into shipped code.
// Usage: node scripts/rename-check.mjs [--deploy]   (--deploy also fails on placeholder wrangler ids)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN = [/alibaba/i, /aliexpress/i, /taobao/i, /1688\.com/i];
const SCAN = ['src', 'public', 'seed', 'scripts', 'migrations', 'README.md'];
const EXT = new Set(['.ts', '.js', '.mjs', '.css', '.html', '.sql', '.md', '.svg', '.json', '.jsonc', '.ps1', '.sh']);
const SELF = 'rename-check.mjs';
const bad = [];

function walk(p) {
  let st; try { st = statSync(p); } catch { return; }
  if (st.isDirectory()) { for (const f of readdirSync(p)) if (f !== 'node_modules' && f !== '.wrangler') walk(join(p, f)); return; }
  if (!EXT.has(extname(p)) || p.endsWith(SELF)) return;
  const lines = readFileSync(p, 'utf8').split('\n');
  lines.forEach((l, i) => { for (const re of FORBIDDEN) if (re.test(l)) bad.push(`${p.slice(root.length + 1)}:${i + 1}: ${re}`); });
}
SCAN.forEach((s) => walk(join(root, s)));

if (process.argv.includes('--deploy')) {
  const w = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
  if (/00000000-0000-0000-0000-000000000000|"id"\s*:\s*"0{32}"/.test(w)) bad.push('wrangler.jsonc: placeholder D1/KV ids (run scripts/provision.mjs)');
}
if (bad.length) { console.error('rename-check FAILED:\n' + bad.map((b) => '  ' + b).join('\n')); process.exit(1); }
console.log('rename-check OK');
