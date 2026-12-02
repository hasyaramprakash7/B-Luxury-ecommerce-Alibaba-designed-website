// Web Push self-test: sends a real push request (src/lib/webpush.ts) to a local mock push service,
// then checks it exactly like a browser push service and device would:
//   1. the VAPID JWT signature verifies with the public key and has the right audience,
//   2. the body decrypts (RFC 8291 aes128gcm) with the device's private key back to the original message.
// Run: node test/webpush.test.mjs   (bundles the TypeScript with esbuild first)
import { webcrypto as crypto } from 'node:crypto';
import { createServer } from 'node:http';
import { buildSync } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = join(tmpdir(), 'bl-webpush-test.mjs');
buildSync({ entryPoints: ['src/lib/webpush.ts'], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'error' });
const { sendPush, b64u, unb64u } = await import(pathToFileURL(out).href);
const te = new TextEncoder();
let fails = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };

// server (VAPID) keys and a fake device subscription
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const keys = { publicKey: b64u(await crypto.subtle.exportKey('raw', vapid.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d, subject: 'https://example.test' };
const device = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey));
const authSecret = crypto.getRandomValues(new Uint8Array(16));

// mock push service
let got;
const srv = createServer((req, res) => { const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => { got = { headers: req.headers, body: new Uint8Array(Buffer.concat(chunks)) }; res.writeHead(201); res.end(); }); });
await new Promise((r) => srv.listen(0, r));
const endpoint = `http://127.0.0.1:${srv.address().port}/push/abc`;
const message = { title: 'B Luxury: Order update', body: 'New paid order #42 (100 units)', url: '/seller/orders', tag: 'order:/seller/orders' };
const status = await sendPush({ endpoint, p256dh: b64u(uaPublic), auth: b64u(authSecret) }, message, keys, { topic: 'order' });
srv.close();
check('push service accepted (201)', status === 201);
check('headers', got.headers['content-encoding'] === 'aes128gcm' && got.headers.ttl && got.headers.urgency === 'high', `${got.headers['content-encoding']} ttl=${got.headers.ttl}`);

// 1. VAPID
const m = /^vapid t=([^,]+), k=(.+)$/.exec(got.headers.authorization || '');
check('vapid header format', !!m);
const [h, c, s] = m[1].split('.');
const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('raw', unb64u(m[2]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), unb64u(s), te.encode(h + '.' + c));
check('vapid signature verifies', ok);
check('vapid audience + expiry', claims.aud === new URL(endpoint).origin && claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 24 * 3600, JSON.stringify(claims));

// 2. decrypt as the device (RFC 8291)
const b = got.body;
const salt = b.slice(0, 16), rs = new DataView(b.buffer, b.byteOffset).getUint32(16), idlen = b[20], asPublic = b.slice(21, 21 + idlen), ct = b.slice(21 + idlen);
check('record header', rs === 4096 && idlen === 65);
const hk = async (saltv, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: saltv, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, device.privateKey, 256));
const info = new Uint8Array([...te.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
const ikm = await hk(authSecret, ecdh, info, 32);
const cek = await hk(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
const nonce = await hk(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
check('padding delimiter', plain[plain.length - 1] === 2);
const decoded = JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
check('decrypted message matches', JSON.stringify(decoded) === JSON.stringify(message), decoded.body);
console.log(fails ? `${fails} check(s) failed` : 'All Web Push checks passed');
process.exit(fails ? 1 : 0);
