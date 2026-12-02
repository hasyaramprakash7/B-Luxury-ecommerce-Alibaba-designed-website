// B2: installable apps (PWA) - manifests, service worker, offline page, /apps download page.
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { layout } from '../views/layout';
import { esc, raw } from '../lib/html';
import { qrSvg } from '../views/seller/qr';

type AppKey = 'shopper' | 'seller' | 'admin';

interface AppDef {
  key: AppKey;
  name: string;
  short: string;
  id: string;
  scope: string;
  start: string;
  theme: string;
  desc: string;
  categories: string[];
  shortcuts: { name: string; short_name?: string; url: string }[];
}

export const APPS: Record<AppKey, AppDef> = {
  shopper: {
    key: 'shopper', name: 'B Luxury', short: 'B Luxury', id: '/?app=shopper', scope: '/', start: '/?source=pwa', theme: '#0a5c4c',
    desc: 'Source from verified suppliers, chat, request quotes and track orders.',
    categories: ['shopping', 'business'],
    shortcuts: [
      { name: 'Search products', short_name: 'Search', url: '/search?source=pwa' },
      { name: 'Cart', url: '/cart?source=pwa' },
      { name: 'My orders', short_name: 'Orders', url: '/orders?source=pwa' },
      { name: 'Post an RFQ', short_name: 'Post RFQ', url: '/rfq/new?source=pwa' },
    ],
  },
  seller: {
    key: 'seller', name: 'B Luxury Seller', short: 'BL Seller', id: '/seller?app=seller', scope: '/seller', start: '/seller?source=pwa', theme: '#0a5c4c',
    desc: 'Run your B Luxury store: products, orders and buyer quotes.',
    categories: ['business', 'productivity'],
    shortcuts: [
      { name: 'Dashboard', url: '/seller?source=pwa' },
      { name: 'Add product', url: '/seller/products/new?source=pwa' },
      { name: 'Orders', url: '/seller/orders?source=pwa' },
    ],
  },
  admin: {
    key: 'admin', name: 'B Luxury Admin', short: 'BL Admin', id: '/admin?app=admin', scope: '/admin', start: '/admin?source=pwa', theme: '#012d24',
    desc: 'Platform administration for B Luxury.',
    categories: ['business', 'productivity'],
    shortcuts: [
      { name: 'Dashboard', url: '/admin?source=pwa' },
      { name: 'Businesses', url: '/admin/main/businesses?source=pwa' },
      { name: 'Admins', url: '/admin/main/admins?source=pwa' },
    ],
  },
};

function manifest(a: AppDef) {
  const icon = (size: number, purpose: string, file: string) => ({ src: `/icons/${file}`, sizes: `${size}x${size}`, type: 'image/png', purpose });
  return {
    id: a.id,
    name: a.name,
    short_name: a.short,
    description: a.desc,
    lang: 'en',
    dir: 'ltr',
    start_url: a.start,
    scope: a.scope,
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    theme_color: a.theme,
    background_color: '#ffffff',
    categories: a.categories,
    icons: [
      icon(192, 'any', `${a.key}-192.png`),
      icon(512, 'any', `${a.key}-512.png`),
      icon(512, 'maskable', `${a.key}-maskable-512.png`),
    ],
    shortcuts: a.shortcuts.map((s) => ({
      name: s.name, short_name: s.short_name || s.name, url: s.url,
      icons: [{ src: `/icons/${a.key}-192.png`, sizes: '192x192', type: 'image/png' }],
    })),
  };
}

const app = new Hono<AppEnv>();

for (const key of ['shopper', 'seller', 'admin'] as AppKey[]) {
  app.get(`/manifest/${key}.webmanifest`, () =>
    new Response(JSON.stringify(manifest(APPS[key])), {
      headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    }));
}

async function asset(env: AppEnv['Bindings'], reqUrl: string, path: string): Promise<Response> {
  let r = await env.ASSETS.fetch(new Request(new URL(path, reqUrl)));
  // Workers Assets may canonicalise (e.g. /offline.html -> /offline); follow a few redirects.
  for (let i = 0; i < 3 && r.status >= 300 && r.status < 400; i++) {
    const loc = r.headers.get('location');
    if (!loc) break;
    r = await env.ASSETS.fetch(new Request(new URL(loc, reqUrl)));
  }
  return r;
}

app.get('/sw.js', async (c) => {
  const r = await asset(c.env, c.req.url, '/sw.js');
  if (!r.ok) return new Response('// service worker unavailable', { status: 404, headers: { 'Content-Type': 'application/javascript' } });
  return new Response((await r.text()) + `
// build: ${c.env.CF_VERSION_METADATA?.id ?? 'dev'}
`, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache',
    },
  });
});

app.get('/offline', async (c) => {
  const r = await asset(c.env, c.req.url, '/offline.html');
  const body = r.ok ? await r.text() : '<h1>You are offline</h1>';
  return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
});

// ---------------------------------------------------------------- /apps page
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const DL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14"/></svg>';

interface Card { key: AppKey; title: string; who: string; features: string[]; web: string; note?: string }
const CARDS: Card[] = [
  { key: 'shopper', title: 'Shopper app', who: 'For buyers sourcing from verified suppliers', web: '/',
    features: ['Search products and compare suppliers', 'Chat with suppliers in real time', 'Track orders with Trade Assurance', 'Post RFQs and receive quotes'] },
  { key: 'seller', title: 'Seller app', who: 'for businesses selling on B Luxury', web: '/seller',
    features: ['Store manager on your phone', 'Add and edit products and stock', 'Manage orders and shipping', 'Answer buyer inquiries and send quotes'] },
  { key: 'admin', title: 'Admin app', who: 'For platform admins', web: '/admin',
    features: ['Review and approve businesses', 'Moderate products and orders', 'Manage staff admins and the audit log'],
    note: 'Admin access needs approval from the main admin. Without it you will not be able to sign in.' },
];

function cardHtml(c: Card, origin: string): string {
  const link = origin + c.web;
  const label = c.key === 'shopper' ? 'Shopper' : c.key === 'seller' ? 'Seller' : 'Admin';
  return `<article class="card pwa-card pwa-card-${c.key}" id="app-${c.key}" data-app-card="${c.key}">
<div class="pwa-card-head"><img class="pwa-icon" src="/icons/${c.key}-192.png" width="72" height="72" alt="" loading="lazy">
<div><h2>${esc(c.title)}</h2><p class="pwa-who">${esc(c.who)}</p></div></div>
<ul class="pwa-features">${c.features.map((f) => `<li>${CHECK}<span>${esc(f)}</span></li>`).join('')}</ul>
${c.note ? `<p class="pwa-note" role="note">${esc(c.note)}</p>` : ''}
<div class="pwa-actions">
<button type="button" class="btn btn-primary" data-install-app="${c.key}">${DL}<span>Install ${label} app</span></button>
<a class="btn" href="${esc(c.web)}">Open web version</a>
<button type="button" class="btn btn-ghost" data-copy-link="${esc(link)}">Copy link</button>
</div>
<details class="pwa-qr"><summary>Show QR code</summary><div class="pwa-qr-box">${qrSvg(link, 150).replace('QR code for your store link', 'QR code for the ' + c.title + ' link')}<p>Scan with your phone camera to open the ${esc(c.title)}.</p></div></details>
</article>`;
}

app.get('/apps', (c) => {
  const origin = new URL(c.req.url).origin;
  const body = `<div class="pwa-hero"><div class="container">
<p class="pwa-eyebrow">Install B Luxury</p><h1>Get the B Luxury apps</h1>
<p class="pwa-lede">Fast, full-screen and works with a flaky connection. No app store needed: install straight from your browser on iPhone, Android or desktop.</p></div></div>
<div class="container pwa-page">
<div class="pwa-grid">${CARDS.map((x) => cardHtml(x, origin)).join('')}</div>
<section class="pwa-howto" aria-labelledby="howto-h"><h2 id="howto-h">How to install</h2>
<details open><summary>iPhone / iPad (Safari)</summary><ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol></details>
<details><summary>Android (Chrome)</summary><ol><li>Tap <b>Install</b> on a card above, or open the browser menu.</li><li>Choose <b>Install app</b> / <b>Add to Home screen</b>.</li><li>Confirm. The app appears in your launcher.</li></ol></details>
<details><summary>Desktop (Chrome / Edge)</summary><ol><li>Click <b>Install</b> on a card above, or the install icon at the right of the address bar.</li><li>Confirm. The app opens in its own window.</li></ol></details>
<p class="pwa-small">The Seller and Admin apps install from their own sections, so each keeps its own icon, window and sign-in.</p></section>
</div>`;
  return c.html(layout({
    title: 'Get the B Luxury apps', description: 'Install the B Luxury Shopper, Seller and Admin apps on your phone or desktop.',
    body: raw(body), chrome: 'market', user: c.get('user'), csrf: c.get('csrf'), canonical: origin + '/apps',
  }));
});

export default app;
