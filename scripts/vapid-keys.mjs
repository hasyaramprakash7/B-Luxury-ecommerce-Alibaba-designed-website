// Creates a VAPID key pair for Web Push and stores it without ever printing the private key.
//   node scripts/vapid-keys.mjs --dev      writes VAPID_* to .dev.vars (local development, git-ignored)
//   node scripts/vapid-keys.mjs --remote   sets VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY as Worker secrets
// Run it once per environment. Changing the keys later makes every device subscribe again.
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const b64u = (b) => Buffer.from(b).toString('base64url');
const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
const priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;

const mode = process.argv[2];
if (mode === '--dev') {
  let vars = existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : '';
  vars = vars.split(/\r?\n/).filter((l) => l && !/^VAPID_(PUBLIC|PRIVATE)_KEY=/.test(l)).join('\n');
  writeFileSync('.dev.vars', (vars ? vars + '\n' : '') + `VAPID_PUBLIC_KEY=${pub}\nVAPID_PRIVATE_KEY=${priv}\n`);
  console.log('Wrote VAPID keys to .dev.vars');
} else if (mode === '--remote') {
  for (const [name, value] of [['VAPID_PUBLIC_KEY', pub], ['VAPID_PRIVATE_KEY', priv]]) {
    const r = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'secret', 'put', name], { input: value, stdio: ['pipe', 'inherit', 'inherit'] });
    if (r.status !== 0) { console.error('Failed to set', name); process.exit(1); }
  }
  console.log('VAPID keys set as Worker secrets. Public key:', pub);
} else {
  console.log('Usage: node scripts/vapid-keys.mjs --dev | --remote');
}
