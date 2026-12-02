#!/usr/bin/env node
// Creates / updates the MAIN (super) admin. Idempotent upsert keyed by username.
//
//   SUPERADMIN_USERNAME=... SUPERADMIN_PASSWORD=... [SUPERADMIN_EMAIL=...] \
//     node scripts/create-superadmin.mjs [--remote] [--persist-to .wrangler/state]
//
// The password is read from the environment only, is never printed and never written to the repo:
// only its PBKDF2 hash (same params/format as src/lib/auth.ts) goes into a temporary SQL file in the OS temp dir,
// which is deleted afterwards.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB_NAME = 'bluxury-db';
const ITERATIONS = 100_000; // must equal PBKDF2_ITERATIONS in src/lib/auth.ts

const args = process.argv.slice(2);
const REMOTE = args.includes('--remote');
const pi = args.indexOf('--persist-to');
const PERSIST = pi >= 0 ? args[pi + 1] : '.wrangler/state';
if (pi >= 0 && !args[pi + 1]) { console.error('--persist-to needs a directory'); process.exit(1); }

const username = (process.env.SUPERADMIN_USERNAME || '').trim().toLowerCase();
const password = process.env.SUPERADMIN_PASSWORD || '';
const email = (process.env.SUPERADMIN_EMAIL || 'superadmin@bluxury.local').trim().toLowerCase();

if (!username || !password) {
  console.error('Set SUPERADMIN_USERNAME and SUPERADMIN_PASSWORD in the environment (they are never read from files or arguments).');
  process.exit(1);
}
if (password.length < 8) { console.error('SUPERADMIN_PASSWORD must be at least 8 characters.'); process.exit(1); }
if (!/^[a-z0-9._-]{3,30}$/.test(username)) { console.error('SUPERADMIN_USERNAME must be 3-30 chars: letters, digits, dot, dash, underscore.'); process.exit(1); }
if (!/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]{2,}$|^[^\s@'"]+@[^\s@'"]+$/.test(email)) { console.error('SUPERADMIN_EMAIL is not a valid email.'); process.exit(1); }

// Same scheme as src/lib/auth.ts: PBKDF2-SHA256, 100k iterations, 16-byte salt, 256-bit key, both base64.
const salt = randomBytes(16);
const hash = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, ITERATIONS, 32, 'sha256').toString('base64');
const saltB64 = salt.toString('base64');

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `INSERT INTO users (email, username, password_hash, salt, role, status, is_super, approved_at)
VALUES (${q(email)}, ${q(username)}, ${q(hash)}, ${q(saltB64)}, 'admin', 'active', 1, datetime('now'))
ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt,
  role = 'admin', status = 'active', is_super = 1;
`;

const dir = mkdtempSync(join(tmpdir(), 'bl-superadmin-'));
const file = join(dir, 'superadmin.sql');
writeFileSync(file, sql, { mode: 0o600 });
try {
  const bin = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  const target = REMOTE ? ['--remote'] : ['--local', '--persist-to', PERSIST];
  const r = spawnSync(process.execPath, [bin, 'd1', 'execute', DB_NAME, ...target, '--file', file, '-y'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (r.status !== 0) {
    console.error('wrangler d1 execute failed:\n' + (r.stderr || r.stdout || '').split(password).join('***'));
    process.exit(r.status || 1);
  }
  console.log(`Main admin "${username}" is ready on ${REMOTE ? 'the REMOTE database' : 'local D1 (' + PERSIST + ')'}. Sign in at /login with that username.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
