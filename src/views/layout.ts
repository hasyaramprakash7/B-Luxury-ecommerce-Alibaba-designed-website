// A2 owns. Shell for every page. Signature is a contract used by all agents.
import { html, raw, esc, SafeHtml } from '../lib/html';
import type { SessionUser } from '../types';
import { icon } from './ui';

export interface LayoutOpts {
  title: string;
  body: SafeHtml | string;
  user?: SessionUser | null;
  description?: string;
  csrf?: string;
  /** 'market' = full marketplace header; 'seller' = seller-center chrome; 'store' = vendor storefront (own header supplied in body) ; 'bare' = no chrome */
  chrome?: 'market' | 'seller' | 'store' | 'bare';
  q?: string;
  themeColor?: string;
  head?: SafeHtml | string;
  scripts?: string[];
  // --- optional additions (A2) ---
  /** seller chrome: which sidebar item is active: dashboard|products|orders|rfq|inquiries|store|analytics */
  active?: string;
  cartCount?: number;
  unreadCount?: number;
  /** search tab preselected in header (products|suppliers) */
  tab?: string;
  /** extra class on <body> */
  bodyClass?: string;
  /** full-width: skip nothing, reserved */
  canonical?: string;
}

const str = (v: SafeHtml | string | undefined) => (v instanceof SafeHtml ? v.value : v == null ? '' : esc(v));
const color = (c?: string) => (c && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '');

const LOGO_MARK = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#ff6a00"/><path d="M12 9h9.5a6.2 6.2 0 0 1 3.4 11.4A6.6 6.6 0 0 1 22 32H12zm5 4.6v5h4a2.5 2.5 0 0 0 0-5zm0 9.2v4.6h5a2.3 2.3 0 0 0 0-4.6z" fill="#fff" fill-rule="evenodd"/><path d="M29 8l1.2 2.8L33 12l-2.8 1.2L29 16l-1.2-2.8L25 12l2.8-1.2z" fill="#ffe2c4"/></svg>`;
export const logo = (cls = '') => raw(`<a class="logo ${cls}" href="/" aria-label="B Luxury home">${LOGO_MARK}<span><b>B</b> Luxury</span></a>`);

function userMenu(u: SessionUser, csrf: string, unread: number): SafeHtml {
  const initial = (u.full_name || u.username || '?').charAt(0).toUpperCase();
  const isVendor = u.role === 'vendor' || !!u.vendor;
  return html`<div class="menu-wrap"><button class="hact keep" type="button" aria-haspopup="true"><span class="avatar">${initial}</span><span class="lbl">Account</span></button>
  <div class="dropdown" role="menu">
    <div style="padding:8px 12px"><b>${u.full_name || u.username}</b><div class="small muted">${u.email}</div></div><hr>
    <a href="/account">My account</a><a href="/orders">My orders</a><a href="/wishlist">Wishlist</a><a href="/rfq">My RFQs</a><a href="/messages">Messages</a>
    ${isVendor ? html`<hr><a href="/seller">Seller center</a>${u.vendor ? html`<a href="/${u.vendor.slug}">My public store</a>` : ''}` : ''}
    ${u.role === 'admin' ? html`<hr><a href="/admin">Admin</a>` : ''}
    <hr><form method="post" action="/logout"><input type="hidden" name="_csrf" value="${csrf}"><button type="submit">Sign out</button></form>
  </div></div>`;
}

const NAV_ICON = (n: string) => icon(n);

function marketHeader(o: LayoutOpts): SafeHtml {
  const u = o.user || null;
  const csrf = o.csrf || '';
  const tab = o.tab === 'suppliers' ? 'suppliers' : 'products';
  const isVendor = !!u && (u.role === 'vendor' || !!u.vendor);
  const cart = o.cartCount || 0, unread = o.unreadCount || 0;
  return html`
<div class="promo">Free sample shipping on your first order &middot; <a href="/rfq/new">Post a request for quotation</a> &middot; Protected by <a href="/verified">Trade Assurance</a></div>
<header class="topbar"><div class="container">
  <button class="burger" type="button" aria-label="Open menu" data-drawer-open>${NAV_ICON('menu')}</button>
  ${logo()}
  <div class="searchbar" role="search">
    <form action="/search" method="get" autocomplete="off" data-search>
      <select name="tab" aria-label="Search in"><option value="products" ${tab === 'products' ? raw('selected') : ''}>Products</option><option value="suppliers" ${tab === 'suppliers' ? raw('selected') : ''}>Suppliers</option></select>
      <input type="search" name="q" value="${o.q || ''}" placeholder="What are you looking for?" aria-label="Search" data-suggest>
      <input type="hidden" name="ai" value="" data-ai-field>
      <button class="ai-toggle" type="button" data-ai-toggle aria-pressed="false" title="AI Mode: describe what you need in plain words">${icon('sparkle')}<span class="t">AI Mode</span></button>
      <button class="sb-btn" type="button" data-image-search title="Search by image" aria-label="Search by image">${icon('camera')}</button>
      <button class="sb-go" type="submit">${icon('search')}<span>Search</span></button>
    </form>
    <input type="file" accept="image/*" hidden data-image-input>
    <div class="suggest" data-suggest-box role="listbox"></div>
  </div>
  <div class="hactions">
    <div class="hlocale"><span>Deliver to</span><b>Worldwide &middot; USD</b></div>
    <a class="hact keep" href="/cart" aria-label="Cart">${icon('cart')}<span class="lbl">Cart</span>${cart ? html`<span class="count">${cart}</span>` : ''}</a>
    <a class="hact" href="/messages" aria-label="Messages">${icon('msg')}<span class="lbl">Messages</span>${unread ? html`<span class="count">${unread}</span>` : ''}</a>
    <a class="hact" href="/orders">${icon('box')}<span class="lbl">Orders</span></a>
    <div class="hauth">${u ? userMenu(u, csrf, unread) : html`<a class="hact keep" href="/login"><span class="lbl" style="font-weight:700">Sign in</span></a><a class="btn btn-outline btn-sm" href="/signup">Create account</a>`}</div>
  </div>
</div></header>
<nav class="subnav" aria-label="Main"><div class="container">
  <button class="sn" type="button" data-mega-toggle aria-expanded="false">${icon('menu')} All categories</button>
  <a class="sn" href="/verified">Verified manufacturers</a>
  <a class="sn" href="/dropshipping">Dropshipping</a>
  <a class="sn" href="/rfq/new">Request for quotation</a>
  <a class="sn" href="/suppliers">Suppliers</a>
  <a class="sn" href="/help">Help Center</a>
  <div class="sn-right">${isVendor ? html`<a class="sn" href="/seller" style="color:var(--brand)">${icon('store')} Seller center</a>` : html`<a class="sn" href="/signup?as=seller" style="color:var(--brand)">${icon('store')} Sell on B Luxury</a>`}</div>
  <div class="mega" data-mega><div class="mega-l" data-mega-l><div class="mega-load">Loading categories&hellip;</div></div><div class="mega-r" data-mega-r></div></div>
</div></nav>
<div class="drawer-bg" data-drawer-close></div>
<aside class="drawer" data-drawer aria-label="Menu">
  <div class="row between" style="margin-bottom:8px">${logo()}<button class="burger" style="display:block" type="button" data-drawer-close aria-label="Close">&times;</button></div>
  ${u ? html`<div class="small muted" style="margin-bottom:6px">Signed in as <b>${u.username}</b></div>` : html`<div class="row" style="margin:8px 0"><a class="btn btn-primary btn-sm" href="/login">Sign in</a><a class="btn btn-outline btn-sm" href="/signup">Create account</a></div>`}
  <a href="/categories">${icon('grid')} All categories</a><a href="/verified">${icon('shield')} Verified manufacturers</a><a href="/dropshipping">${icon('truck')} Dropshipping</a>
  <a href="/rfq/new">${icon('doc')} Request for quotation</a><a href="/suppliers">${icon('factory')} Suppliers</a><a href="/orders">${icon('box')} Orders</a><a href="/wishlist">${icon('heart')} Wishlist</a><a href="/help">${icon('help')} Help Center</a>
  ${isVendor ? html`<a href="/seller">${icon('store')} Seller center</a>` : html`<a href="/signup?as=seller">${icon('store')} Sell on B Luxury</a>`}
  ${u ? html`<form method="post" action="/logout"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn btn-block" style="margin-top:12px" type="submit">Sign out</button></form>` : ''}
</aside>`;
}

function marketFooter(): SafeHtml {
  const y = new Date().getFullYear();
  return html`
<section class="assure" aria-label="Why B Luxury"><div class="container">
  <div class="assure-item">${icon('shield')}<div><b>Trade Assurance</b><span>Payments held in escrow until you confirm delivery.</span></div></div>
  <div class="assure-item">${icon('check')}<div><b>Verified suppliers</b><span>Business licences and factories checked.</span></div></div>
  <div class="assure-item">${icon('truck')}<div><b>Tracked delivery</b><span>Follow every order from factory to door.</span></div></div>
  <div class="assure-item">${icon('help')}<div><b>Dispute support</b><span>Our team steps in if something goes wrong.</span></div></div>
</div></section>
<footer class="footer"><div class="container">
  <div class="footer-cols">
    <div>${logo()}<p style="margin-top:12px">B Luxury connects buyers with verified manufacturers and wholesalers. Source, compare, negotiate and order with confidence.</p></div>
    <div><h4>Buy</h4><ul><li><a href="/categories">All categories</a></li><li><a href="/rfq/new">Request for quotation</a></li><li><a href="/dropshipping">Dropshipping</a></li><li><a href="/suppliers">Find suppliers</a></li></ul></div>
    <div><h4>Sell</h4><ul><li><a href="/signup?as=seller">Become a supplier</a></li><li><a href="/seller">Seller center</a></li><li><a href="/verified">Get verified</a></li></ul></div>
    <div><h4>Support</h4><ul><li><a href="/help">Help Center</a></li><li><a href="/help#ta">Trade Assurance</a></li><li><a href="/help#shipping">Shipping &amp; delivery</a></li><li><a href="/help#disputes">Disputes &amp; refunds</a></li></ul></div>
    <div><h4>Company</h4><ul><li><a href="/help#about">About B Luxury</a></li><li><a href="/verified">Verification programme</a></li><li><a href="/login">Sign in</a></li></ul></div>
  </div>
  <div class="footer-bottom"><span>&copy; ${y} B Luxury. All rights reserved.</span><span>Payments in this demo are simulated escrow.</span></div>
</div></footer>
<nav class="bottomnav" aria-label="Mobile"><a href="/" data-nav="home">${icon('home')}Home</a><a href="/categories" data-nav="categories">${icon('grid')}Categories</a><a href="/messages" data-nav="messages">${icon('msg')}Messages</a><a href="/cart" data-nav="cart">${icon('cart')}Cart</a><a href="/account" data-nav="account">${icon('user')}Account</a></nav>`;
}

const SELLER_NAV: [string, string, string, string][] = [
  ['dashboard', '/seller', 'Dashboard', 'dash'], ['products', '/seller/products', 'Products', 'box'], ['orders', '/seller/orders', 'Orders', 'truck'],
  ['rfq', '/seller/rfq', 'RFQ', 'doc'], ['inquiries', '/seller/inquiries', 'Inquiries', 'inbox'], ['store', '/seller/store', 'Store', 'store'], ['analytics', '/seller/analytics', 'Analytics', 'chart'],
];

function sellerChrome(o: LayoutOpts, body: string): string {
  const u = o.user;
  const nav = SELLER_NAV.map(([k, href, label, ic]) => html`<a href="${href}" ${o.active === k ? raw('class="on" aria-current="page"') : ''}>${icon(ic)} ${label}</a>`).map(String).join('');
  return `<header class="seller-top"><div class="container">${logo()}<span style="opacity:.7">Seller center</span><span style="margin-left:auto"></span>${u?.vendor ? `<a href="/${esc(u.vendor.slug)}">View my store</a>` : ''}<a href="/">Marketplace</a>${u ? `<form method="post" action="/logout" style="margin:0"><input type="hidden" name="_csrf" value="${esc(o.csrf || '')}"><button class="btn btn-sm btn-ghost" style="color:#fff" type="submit">Sign out</button></form>` : ''}</div></header>
<div class="seller-shell"><aside class="seller-side"><nav class="seller-nav" aria-label="Seller">${nav}</nav></aside><main class="seller-main" id="main">${body}</main></div>`;
}

export function layout(o: LayoutOpts): string {
  const chrome = o.chrome || 'market';
  const body = str(o.body);
  const brand = color(o.themeColor);
  const desc = o.description || 'B Luxury: source from verified manufacturers and wholesalers. Compare prices, request quotes and order with Trade Assurance.';
  const title = o.title.includes('B Luxury') ? o.title : o.title + ' | B Luxury';
  let inner: string;
  if (chrome === 'market') {
    inner = String(marketHeader(o)) + `<main id="main">${body}</main>` + String(marketFooter());
  } else if (chrome === 'seller') {
    inner = sellerChrome(o, body);
  } else if (chrome === 'store') {
    inner = `<div class="store-bar"><div class="container"><span>${String(logo())}</span><span><a href="/">Marketplace</a> &middot; <a href="/rfq/new">RFQ</a> &middot; ${o.user ? `<a href="/account">${esc(o.user.username)}</a>` : '<a href="/login">Sign in</a>'}</span></div></div><main id="main">${body}</main>
<footer class="footer" style="margin-top:30px"><div class="container footer-bottom" style="border:0;margin:0"><span>Powered by <a href="/">B Luxury</a> &middot; Protected by Trade Assurance</span><span><a href="/help">Help</a></span></div></footer>`;
  } else {
    inner = `<main id="main" style="flex:1">${body}</main>`;
  }
  const scripts = ['/js/market.js', ...(o.scripts || [])];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="${brand || '#ff6a00'}"><meta name="color-scheme" content="light dark">
${o.csrf ? `<meta name="csrf" content="${esc(o.csrf)}">` : ''}${o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : ''}
<link rel="icon" href="/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/app.css">
${brand ? `<style>:root{--brand:${brand};--brand-d:${brand}}</style>` : ''}${str(o.head)}
</head><body class="chrome-${chrome}${o.bodyClass ? ' ' + esc(o.bodyClass) : ''}" data-chrome="${chrome}">
<a class="sr-only" href="#main">Skip to content</a>
${inner}
<div id="toasts" role="status" aria-live="polite"></div>
<div class="cmp-tray" data-cmp-tray><div class="container"><div class="cmp-items" data-cmp-items></div><a class="btn btn-primary btn-sm" data-cmp-go href="/compare">Compare</a><button class="btn btn-sm" type="button" data-cmp-clear>Clear</button></div></div>
${scripts.map((s) => `<script src="${esc(s)}" defer></script>`).join('\n')}
</body></html>`;
}
