// Run: node test/perstore.test.mjs <storeA> <storeB>   (local dev on :8788)
// Per-store sign-in on the vendor-app address, against local dev (Host header = bluxury-apps.localhost).
import http from 'node:http';
const HOST = 'bluxury-apps.localhost', A = process.argv[2], B = process.argv[3];
const jar = {};
function req(method, path, { body, headers = {} } = {}) {
  return new Promise((res, rej) => {
    const ck = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    const h = { Host: HOST, ...(ck ? { cookie: ck } : {}), ...headers };
    if (body) { h['content-type'] = 'application/x-www-form-urlencoded'; h['content-length'] = Buffer.byteLength(body); h.origin = 'http://' + HOST; }
    const r = http.request({ host: '127.0.0.1', port: 8788, method, path, headers: h }, (s) => {
      let d = ''; s.on('data', (x) => (d += x)); s.on('end', () => {
        for (const c of [].concat(s.headers['set-cookie'] || [])) {
          const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1);
          if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) || v === '') delete jar[k]; else jar[k] = v;
        }
        res({ status: s.statusCode, location: s.headers.location, text: d });
      });
    });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
}
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const signedIn = async (slug) => !/\/x\/login/.test((await req('GET', `/${slug}/x/account`, { headers: { referer: `http://${HOST}/${slug}/` } })).location || '');

const u = 'ps' + Date.now().toString(36);
const r1 = await req('POST', `/${A}/x/signup`, { body: new URLSearchParams({ as: 'buyer', email: u + '@example.com', username: u, password: 'test-pass-123', full_name: 'Per Store' }).toString(), headers: { referer: `http://${HOST}/${A}/x/signup` } });
ok(jar['bl_s_' + A] && !jar.bl_session, `sign-up in ${A} sets only ${A}'s cookie (${r1.status}; cookies: ${Object.keys(jar).join(',')})`);
ok(await signedIn(A), `signed in to ${A}`);
ok(!(await signedIn(B)), `not signed in to ${B}`);
const login = await req('GET', `/${B}/x/login`, { headers: { referer: `http://${HOST}/${B}/` } });
ok(/Continue as Per Store/.test(login.text), `${B} sign-in page offers "Continue as"`);
const cont = await req('POST', '/auth/continue', { body: 'next=%2F', headers: { referer: `http://${HOST}/${B}/x/login` } });
ok(cont.status === 303 && cont.location === `/${B}/` && jar['bl_s_' + B], `one tap signs in to ${B} (${cont.status} ${cont.location})`);
ok(await signedIn(B), `signed in to ${B}`);
// sign out of B only
const acct = await req('GET', `/${B}/x/account`, { headers: { referer: `http://${HOST}/${B}/` } });
const csrf = (acct.text.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';
const out = await req('POST', `/${B}/x/logout`, { body: '_csrf=' + encodeURIComponent(csrf), headers: { referer: `http://${HOST}/${B}/x/account` } });
ok(out.status === 303 && !jar['bl_s_' + B], `sign out of ${B} (${out.status})`);
ok(!(await signedIn(B)), `${B} signed out`);
ok(await signedIn(A), `${A} still signed in`);
