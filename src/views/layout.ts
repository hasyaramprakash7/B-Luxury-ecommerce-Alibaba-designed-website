// B1 owns. Shell for every page. Signature is a contract used by all agents.
import { html, raw, esc, SafeHtml } from '../lib/html';
import type { SessionUser } from '../types';
import { icon } from './ui';

export interface LayoutOpts {
  title: string;
  body: SafeHtml | string;
  user?: SessionUser | null;
  description?: string;
  csrf?: string;
  /** 'market' = full marketplace header; 'seller' = seller-center / admin sidebar chrome; 'store' = vendor storefront (own header supplied in body) ; 'bare' = no chrome */
  chrome?: 'market' | 'seller' | 'store' | 'bare';
  q?: string;
  themeColor?: string;
  head?: SafeHtml | string;
  scripts?: string[];
  // --- optional additions ---
  /** seller chrome: active sidebar item. Seller: dashboard|products|orders|rfq|inquiries|store|analytics. Admin: an href (e.g. '/admin/orders') or key (dashboard|businesses|admins|users|products|orders|categories|audit) */
  active?: string;
  cartCount?: number;
  unreadCount?: number;
  /** search tab preselected in header (products|suppliers) */
  tab?: string;
  /** extra class on <body> */
  bodyClass?: string;
  canonical?: string;
  /** Which installable app this page belongs to. Default: chrome==='seller' ? 'seller' : 'shopper'. Admin pages pass 'admin'. */
  app?: 'shopper' | 'seller' | 'admin';
  /** Vendor storefront branding: switches the chrome to the vendor's own bar, cart and installable app. */
  store?: { slug: string; name: string; logo?: string | null; color?: string | null };
}

/** Vendor app chrome (shared by native store pages and re-skinned shared pages). All links stay inside /<slug>/. */
/** A vendor's colour replaces every B Luxury green and gold shade (bars, buttons, prices, chips, accents),
 *  in light and dark mode. `brand` must already be a safe, readable #hex (customAccent). */
export function vendorPalette(brand: string): string {
  const m = (pct: number, w: string) => `color-mix(in srgb,${brand} ${pct}%,${w})`;
  const shared = `--brand:${brand};--brand-600:${brand};--brand-d:${brand};--brand-400:${m(75, '#fff')};--gold:${brand};--accent:${brand};`
    + `--gold-bright:${m(55, '#fff')};--gold-grad:linear-gradient(135deg,${m(80, '#fff')},${brand} 55%,${m(75, '#000')});`
    + `--bar:linear-gradient(135deg,${m(72, '#000')} 0%,${brand} 100%)`;
  const light = `${shared};--brand-700:${m(82, '#000')};--brand-900:${m(55, '#000')};--brand-100:${m(18, '#fff')};--brand-50:${m(8, '#fff')};--gold-deep:${m(80, '#000')};--gold-50:${m(8, '#fff')}`;
  const dark = `${shared};--brand-700:${m(70, '#fff')};--brand-900:${m(55, '#000')};--brand-100:${m(28, '#04140f')};--brand-50:${m(16, '#04140f')};--gold-deep:${m(65, '#fff')};--gold-50:${m(16, '#04140f')}`;
  return `<style>:root{${light}}:root[data-theme=dark]{${dark}}@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${dark}}}`
    + `.store-search button,.btn-gold,.btn-gold:hover,.sb-init{color:#fff}.btn-gold{box-shadow:0 2px 10px ${m(35, 'transparent')}}::selection{color:#fff}`
    // these stay B Luxury gold in every store: discount tags, rating stars, cart count bubbles, Install button
    + `.pcard-tag,.stars,.count,.get-app{--gold:#b78d44;--gold-bright:#f1c56c;--gold-deep:#976f2e;--gold-grad:linear-gradient(135deg,#f1c56c,#b78d44 55%,#976f2e)}`
    + `.get-app.btn-gold,.get-app.btn-gold:hover{color:#2a1d05;box-shadow:0 2px 10px rgba(183,141,68,.35)}`
    // category icons in gold; footer in a deep shade of the vendor colour instead of B Luxury green
    + `.cat-ic .ci{color:#b78d44}.footer{background:linear-gradient(180deg,${m(62, '#000')},${m(48, '#000')} 70%);color:#e6e2ee;border-top-color:#b78d44}</style>`;
}

export function storeBar(o: LayoutOpts): string {
  const s = o.store!, b = '/' + s.slug, x = b + '/x', u = o.user;
  const mark = s.logo ? `<img src="${esc(s.logo)}" alt="" width="40" height="40">` : `<span class="sb-init">${esc((s.name || '?').charAt(0).toUpperCase())}</span>`;
  const nm = esc(s.name);
  const next = encodeURIComponent(b);
  return `<div class="store-top"><div class="container store-top-in">
  <a class="store-brand" href="${esc(b)}" aria-label="${nm} home">${mark}<span>${nm}</span></a>
  <form class="store-search" action="${esc(b)}/products" method="get" role="search"><input type="search" name="q" value="${esc(o.q || '')}" placeholder="Search ${nm}" aria-label="Search this store" autocomplete="off" enterkeyhint="search" data-suggest data-suggest-store="${esc(s.slug)}"><button type="submit" aria-label="Search">${icon('search')}</button><div class="suggest" data-suggest-box role="listbox"></div></form>
  <div class="store-actions">
    <a class="btn btn-gold btn-sm get-app web-only" href="${esc(b)}" data-install hidden>${icon('install')}<span>Install app</span></a>
    <a class="hact keep" href="${esc(b)}/cart" aria-label="Cart">${icon('cart')}<span class="lbl">Cart</span><span class="count" data-cart-count hidden></span></a>
    ${u ? `<a class="hact st-acct" href="${esc(x)}/account" aria-label="Account"><span class="avatar">${esc((u.full_name || u.username || '?').charAt(0).toUpperCase())}</span><span class="lbl">Account</span></a>` : `<a class="hact st-acct" href="${esc(x)}/login?next=${next}" aria-label="Sign in">${icon('user')}<span class="lbl">Sign in</span></a>`}
    <button class="hact keep st-menu" type="button" aria-label="Open menu" data-drawer-open>${icon('menu')}<span class="lbl">Menu</span></button>
  </div>
</div></div>
<div class="drawer-bg" data-drawer-close></div>
<aside class="drawer sheet" data-drawer aria-label="Menu" role="dialog">
  <div class="sheet-grab" aria-hidden="true"></div>
  <div class="row between" style="margin-bottom:8px"><a class="store-brand st-dk" href="${esc(b)}">${mark}<span>${nm}</span></a><button class="icon-btn" type="button" data-drawer-close aria-label="Close menu">${icon('close')}</button></div>
  ${u ? `<div class="small muted" style="margin:4px 0 8px">Signed in as <b>${esc(u.username)}</b></div>` : `<div class="row" style="margin:8px 0"><a class="btn btn-primary" href="${esc(x)}/login?next=${next}">Sign in</a><a class="btn btn-outline" href="${esc(x)}/signup?next=${next}">Create account</a></div>`}
  <div class="sheet-list">
    <a href="${esc(b)}">${icon('home')} Home</a><a href="${esc(b)}/products">${icon('grid')} All products</a><a href="${esc(b)}/custom">${icon('sparkle')} Customized service</a>
    <a href="${esc(b)}/profile">${icon('store')} Company profile</a><a href="${esc(b)}/reviews">${icon('check')} Reviews</a><a href="${esc(b)}/contact">${icon('msg')} Contact</a>
    <a href="${esc(b)}/cart">${icon('cart')} Cart</a><a href="${esc(x)}/orders">${icon('orders')} My orders</a><a href="${esc(x)}/messages">${icon('inbox')} Messages</a><a href="${esc(x)}/wishlist">${icon('heart')} Wishlist</a><a href="${esc(x)}/account">${icon('user')} My account</a>
    <a class="web-only" href="${esc(b)}" data-install>${icon('install')} Install app</a>
  </div>
  <div class="sheet-foot">${themeToggle('tt-wide')}<span class="small muted">Theme</span></div>
  ${u ? `<form method="post" action="${esc(x)}/logout"><input type="hidden" name="_csrf" value="${esc(o.csrf || '')}"><button class="btn btn-block" style="margin-top:12px" type="submit">Sign out</button></form>` : ''}
</aside>`;
}
export function storeFooter(o: LayoutOpts): string {
  const s = o.store!, b = '/' + s.slug, x = b + '/x';
  return `<footer class="footer footer-slim"><div class="container footer-bottom" style="border:0;margin:0;padding:0"><span>&copy; ${esc(s.name)}</span><span><a href="${esc(b)}/contact">Contact</a><span class="web-only"> &middot; Powered by <a href="/?home">B Luxury</a></span></span></div></footer>
<nav class="bottomnav store-tabs" aria-label="Store"><a href="${esc(b)}" data-nav="home">${icon('home')}<span>Home</span></a><a href="${esc(b)}/categories" data-nav="categories">${icon('grid')}<span>Categories</span></a><a href="${esc(x)}/messages" data-nav="messages">${icon('msg')}<span>Messages</span></a><a href="${esc(b)}/cart" data-nav="cart">${icon('cart')}<span>Cart</span><span class="count" data-cart-count hidden></span></a><a href="${esc(x)}/account" data-nav="account">${icon('user')}<span>Account</span></a></nav>`;
}

const str = (v: SafeHtml | string | undefined) => (v instanceof SafeHtml ? v.value : v == null ? '' : esc(v));
const color = (c?: string) => (c && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '');

const LOGO_MARK = `<img src="/img/logo-bluxury.png" alt="" width="40" height="40" decoding="async">`;
export const logo = (cls = '') => raw(`<a class="logo ${cls}" href="/" aria-label="B Luxury home">${LOGO_MARK}<span><b>B</b> Luxury</span></a>`);

/** Sun/moon pill switch. Behaviour lives in market.js ([data-theme-toggle]). */
const themeToggle = (cls = '') => raw(`<button class="theme-toggle ${cls}" type="button" role="switch" aria-checked="false" aria-label="Dark mode" title="Toggle light / dark theme" data-theme-toggle><span class="tt-track"><span class="tt-ic tt-sun">${icon('sun')}</span><span class="tt-ic tt-moon">${icon('moon')}</span><span class="tt-thumb"></span></span></button>`);

function userMenu(u: SessionUser, csrf: string): SafeHtml {
  const initial = (u.full_name || u.username || '?').charAt(0).toUpperCase();
  const isVendor = u.role === 'vendor' || !!u.vendor;
  return html`<div class="menu-wrap"><button class="hact keep" type="button" aria-haspopup="true"><span class="avatar">${initial}</span><span class="lbl">Account</span></button>
  <div class="dropdown" role="menu">
    <div style="padding:8px 12px"><b>${u.full_name || u.username}</b><div class="small muted">${u.email}</div></div><hr>
    <a href="/account">${icon('user')} My account</a><a href="/orders">${icon('orders')} My orders</a><a href="/wishlist">${icon('heart')} Wishlist</a><a href="/rfq">${icon('rfq')} My RFQs</a><a href="/messages">${icon('msg')} Messages</a>
    ${isVendor ? html`<hr><a href="/seller">${icon('store')} Seller center</a>${u.vendor ? html`<a href="/${u.vendor.slug}">${icon('globe')} My public store</a>` : ''}` : ''}
    ${u.role === 'admin' ? html`<hr><a href="/admin">${icon('settings')} Admin</a>` : ''}
    <hr><form method="post" action="/logout"><input type="hidden" name="_csrf" value="${csrf}"><button type="submit">Sign out</button></form>
  </div></div>`;
}

function marketHeader(o: LayoutOpts): SafeHtml {
  const u = o.user || null;
  const csrf = o.csrf || '';
  const tab = o.tab === 'suppliers' ? 'suppliers' : 'products';
  const isVendor = !!u && (u.role === 'vendor' || !!u.vendor);
  const cart = o.cartCount || 0, unread = o.unreadCount || 0;
  return html`
<div class="promo"><span>${icon('sparkle')} Free sample shipping on your first order</span><span class="promo-sep">&middot;</span><a href="/rfq/new">Request a quotation</a><span class="promo-sep">&middot;</span><span>Protected by <a href="/verified">Trade Assurance</a></span></div>
<header class="topbar"><div class="container">
  <button class="burger" type="button" aria-label="Open menu" data-drawer-open>${icon('menu')}</button>
  ${logo()}
  <div class="searchbar" role="search">
    <form action="/search" method="get" autocomplete="off" data-search>
      <select name="tab" aria-label="Search in"><option value="products" ${tab === 'products' ? raw('selected') : ''}>Products</option><option value="suppliers" ${tab === 'suppliers' ? raw('selected') : ''}>Suppliers</option></select>
      <input type="search" name="q" value="${o.q || ''}" placeholder="Search products, brands, suppliers" aria-label="Search" data-suggest enterkeyhint="search">
      <input type="hidden" name="ai" value="" data-ai-field>
      <button class="ai-toggle" type="button" data-ai-toggle aria-pressed="false" title="AI Mode: describe what you need in plain words">${icon('sparkle')}<span class="t">AI Mode</span></button>
      <button class="sb-btn" type="button" data-image-search title="Search by image" aria-label="Search by image">${icon('camera')}</button>
      <button class="sb-go" type="submit" aria-label="Search">${icon('search')}<span>Search</span></button>
    </form>
    <input type="file" accept="image/*" hidden data-image-input>
    <div class="suggest" data-suggest-box role="listbox"></div>
  </div>
  <div class="hactions">
    <a class="btn btn-gold btn-sm get-app" href="/apps" data-install>${icon('install')}<span>Get the app</span></a>
    ${themeToggle()}
    <div class="hlocale" title="Language and currency">${icon('globe')}<span>EN &middot; USD</span></div>
    <a class="hact" href="/messages" aria-label="Messages">${icon('msg')}<span class="lbl">Messages</span>${unread ? html`<span class="count">${unread}</span>` : ''}</a>
    <a class="hact" href="/orders" aria-label="Orders">${icon('orders')}<span class="lbl">Orders</span></a>
    <a class="hact keep" href="/cart" aria-label="Cart">${icon('cart')}<span class="lbl">Cart</span><span class="count" data-cart-count ${cart ? '' : raw('hidden')}>${cart || ''}</span></a>
    <div class="hauth">${u ? userMenu(u, csrf) : html`<a class="hact keep" href="/login" aria-label="Sign in">${icon('user')}<span class="lbl">Sign in</span></a><a class="btn btn-gold-outline btn-sm" href="/signup">Create account</a>`}</div>
  </div>
</div></header>
<nav class="subnav" aria-label="Main"><div class="container">
  <button class="sn sn-all" type="button" data-mega-toggle aria-expanded="false">${icon('menu')} All categories ${icon('chev', 'sn-chev')}</button>
  <a class="sn" href="/verified">${icon('badge-check')} Verified manufacturers</a>
  <a class="sn" href="/dropshipping">Dropshipping</a>
  <a class="sn" href="/rfq/new">Request for quotation</a>
  <a class="sn" href="/suppliers">Suppliers</a>
  <a class="sn" href="/help">Help Center</a>
  <div class="sn-right">${isVendor ? html`<a class="sn sn-gold" href="/seller">${icon('store')} Seller center</a>` : html`<a class="sn sn-gold" href="/signup?as=seller">${icon('store')} Sell on B Luxury</a>`}</div>
  <div class="mega" data-mega><div class="mega-l" data-mega-l><div class="mega-load">Loading categories&hellip;</div></div><div class="mega-r" data-mega-r></div></div>
</div></nav>
<div class="drawer-bg" data-drawer-close></div>
<aside class="drawer sheet" data-drawer aria-label="Menu" role="dialog">
  <div class="sheet-grab" aria-hidden="true"></div>
  <div class="row between" style="margin-bottom:6px">${logo()}<button class="icon-btn" type="button" data-drawer-close aria-label="Close menu">${icon('close')}</button></div>
  ${u ? html`<div class="small muted" style="margin:4px 0 8px">Signed in as <b>${u.username}</b></div>` : html`<div class="row" style="margin:8px 0"><a class="btn btn-primary" href="/login">Sign in</a><a class="btn btn-outline" href="/signup">Create account</a></div>`}
  <div class="sheet-list">
  <a href="/categories">${icon('grid')} All categories</a><a href="/verified">${icon('badge-check')} Verified manufacturers</a><a href="/dropshipping">${icon('truck')} Dropshipping</a>
  <a href="/rfq/new">${icon('rfq')} Request for quotation</a><a href="/suppliers">${icon('factory')} Suppliers</a><a href="/orders">${icon('orders')} Orders</a><a href="/wishlist">${icon('heart')} Wishlist</a><a href="/help">${icon('help')} Help Center</a>
  ${isVendor ? html`<a href="/seller">${icon('store')} Seller center</a>` : html`<a href="/signup?as=seller">${icon('store')} Sell on B Luxury</a>`}
  <a href="/apps" data-install>${icon('install')} Get the app</a>
  </div>
  <div class="sheet-foot">${themeToggle('tt-wide')}<span class="small muted">Theme</span></div>
  ${u ? html`<form method="post" action="/logout"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn btn-block" style="margin-top:12px" type="submit">Sign out</button></form>` : ''}
</aside>`;
}

function marketFooter(): SafeHtml {
  const y = new Date().getFullYear();
  return html`
<section class="assure" aria-label="Why B Luxury"><div class="container">
  <div class="assure-item">${icon('shield')}<div><b>Trade Assurance</b><span>Payments held in escrow until you confirm delivery.</span></div></div>
  <div class="assure-item">${icon('badge-check')}<div><b>Verified suppliers</b><span>Business licences and factories checked.</span></div></div>
  <div class="assure-item">${icon('truck')}<div><b>Tracked delivery</b><span>Follow every order from factory to door.</span></div></div>
  <div class="assure-item">${icon('help')}<div><b>Dispute support</b><span>Our team steps in if something goes wrong.</span></div></div>
</div></section>
<footer class="footer"><div class="container">
  <div class="footer-cols">
    <div class="footer-brand">${logo()}<p>B Luxury connects buyers with verified manufacturers and wholesalers. Source, compare, negotiate and order with confidence.</p>
      <div class="app-badges"><a class="app-badge" href="/apps">${icon('install')}<span><small>Install the</small><b>Shopper app</b></span></a><a class="app-badge" href="/apps">${icon('store')}<span><small>Install the</small><b>Seller app</b></span></a></div></div>
    <div><h4>Buy</h4><ul><li><a href="/categories">All categories</a></li><li><a href="/rfq/new">Request for quotation</a></li><li><a href="/dropshipping">Dropshipping</a></li><li><a href="/suppliers">Find suppliers</a></li></ul></div>
    <div><h4>Sell</h4><ul><li><a href="/signup?as=seller">Become a supplier</a></li><li><a href="/seller">Seller center</a></li><li><a href="/verified">Get verified</a></li><li><a href="/apps">Seller app</a></li></ul></div>
    <div><h4>Support</h4><ul><li><a href="/help">Help Center</a></li><li><a href="/help#ta">Trade Assurance</a></li><li><a href="/help#shipping">Shipping &amp; delivery</a></li><li><a href="/help#disputes">Disputes &amp; refunds</a></li><li><a href="/privacy">Privacy Policy</a></li><li><a href="/terms">Terms of Service</a></li></ul></div>
    <div><h4>Company</h4><ul><li><a href="/help#about">About B Luxury</a></li><li><a href="/verified">Verification programme</a></li><li><a href="/apps">Get the apps</a></li><li><a href="/login">Sign in</a></li></ul></div>
  </div>
  <div class="pay-row" aria-label="Payment and trust">${icon('lock')}<span class="pay">Secure escrow</span><span class="pay">Visa</span><span class="pay">Mastercard</span><span class="pay">Bank transfer</span><span class="pay">${icon('shield')} Trade Assurance</span><span class="pay">${icon('badge-check')} Verified suppliers</span></div>
  <div class="footer-bottom"><span>&copy; ${y} B Luxury. All rights reserved.</span><span>Payments in this demo are simulated escrow.</span></div>
</div></footer>
<nav class="bottomnav" aria-label="Mobile"><a href="/" data-nav="home">${icon('home')}<span>Home</span></a><a href="/categories" data-nav="categories">${icon('grid')}<span>Categories</span></a><a href="/messages" data-nav="messages">${icon('msg')}<span>Messages</span></a><a href="/cart" data-nav="cart">${icon('cart')}<span>Cart</span></a><a href="/account" data-nav="account">${icon('user')}<span>Account</span></a></nav>`;
}

const SELLER_NAV: [string, string, string, string][] = [
  ['dashboard', '/seller', 'Dashboard', 'dash'], ['products', '/seller/products', 'Products', 'box'], ['orders', '/seller/orders', 'Orders', 'truck'],
  ['rfq', '/seller/rfq', 'RFQ', 'rfq'], ['inquiries', '/seller/inquiries', 'Inquiries', 'inbox'], ['store', '/seller/store', 'Store', 'store'], ['analytics', '/seller/analytics', 'Analytics', 'chart'], ['app', '/seller/app', 'My app', 'install'],
];
/** [key, href, label, icon, superOnly] */
const ADMIN_NAV: [string, string, string, string, boolean][] = [
  ['dashboard', '/admin', 'Dashboard', 'dash', false],
  ['businesses', '/admin/main/businesses', 'Businesses', 'building', true],
  ['admins', '/admin/main/admins', 'Admins', 'lock', true],
  ['users', '/admin/main/users', 'Users', 'users', true],
  ['homepage', '/admin/main/homepage', 'Homepage banner', 'grid', true],
  ['credentials', '/admin/main/credentials', 'Demo logins', 'lock', true],
  ['products', '/admin/products', 'Products', 'box', false],
  ['orders', '/admin/orders', 'Orders', 'truck', false],
  ['categories', '/admin/categories', 'Categories', 'grid', false],
  ['audit', '/admin/audit', 'Audit', 'audit', false],
];

function sellerChrome(o: LayoutOpts, body: string, app: 'seller' | 'admin' | 'shopper'): string {
  const u = o.user;
  const isAdmin = app === 'admin';
  const act = (o.active || '').replace(/\/+$/, '') || (isAdmin ? '/admin' : '');
  const items = isAdmin
    ? ADMIN_NAV.filter((n) => !n[4] || u?.is_super).map(([k, href, label, ic]) => ({ on: act === k || act === href || (k === 'dashboard' && act === '/admin'), href, label, ic }))
    : SELLER_NAV.map(([k, href, label, ic]) => ({ on: act === k || act === href, href, label, ic }));
  const nav = items.map((n) => html`<a href="${n.href}" ${n.on ? raw('class="on" aria-current="page"') : ''}>${icon(n.ic)}<span>${n.label}</span></a>`).map(String).join('');
  const install = `<a class="side-install" href="/apps" data-install>${String(icon('install'))}<span>Install ${isAdmin ? 'Admin' : 'Seller'} app</span></a>`;
  const label = isAdmin ? 'Admin' : 'Seller center';
  return `<header class="seller-top"><div class="container">${logo()}<span class="st-label">${label}</span><span class="st-spacer"></span>${!isAdmin && u?.vendor ? `<a class="st-link" href="/${esc(u.vendor.slug)}">${String(icon('globe'))}<span>View my store</span></a>` : ''}<a class="st-link" href="/">${String(icon('home'))}<span>Marketplace</span></a>${String(themeToggle('tt-dark'))}${u ? `<form method="post" action="/logout" style="margin:0"><input type="hidden" name="_csrf" value="${esc(o.csrf || '')}"><button class="btn btn-sm btn-ghost st-out" type="submit">Sign out</button></form>` : ''}</div></header>
<div class="seller-shell"><aside class="seller-side"><nav class="seller-nav" aria-label="${label}">${nav}${install}</nav></aside><main class="seller-main" id="main">${body}</main></div>`;
}

const THEME_BOOT = `(function(){try{var t=localStorage.getItem('bl_theme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t)}catch(e){}try{var de=document.documentElement,sa=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone;if(sa)de.classList.add('is-app');var seg=location.pathname.split('/')[1]||'';if(/[?&]source=pwa\\b/.test(location.search))sessionStorage.setItem('bl_app',seg||'main');var va=/^bluxury-apps\./.test(location.host)&&seg;if(va)de.classList.add('vendor-scope');if(sa&&seg&&sessionStorage.getItem('bl_app')===seg)de.classList.add('vendor-app')}catch(e){}})()`;

export function layout(o: LayoutOpts): string {
  const chrome = o.chrome || 'market';
  const app = o.app || (chrome === 'seller' ? 'seller' : 'shopper');
  const body = str(o.body);
  const brand = color(o.themeColor);
  const desc = o.description || 'B Luxury: source from verified manufacturers and wholesalers. Compare prices, request quotes and order with Trade Assurance.';
  const title = o.store ? o.title.replace(/s*[|—-]s*B Luxurys*$/, '') : o.title.includes('B Luxury') ? o.title : o.title + ' | B Luxury';
  let inner: string;
  if (chrome === 'market') {
    inner = '<!--bl:hdr-->' + String(marketHeader(o)) + '<!--/bl:hdr--><main id="main">' + body + '</main><!--bl:ftr-->' + String(marketFooter()) + '<!--/bl:ftr-->';
  } else if (chrome === 'seller') {
    inner = sellerChrome(o, body, app);
  } else if (chrome === 'store') {
    inner = o.store
      ? `${storeBar(o)}<main id="main">${body}</main>${storeFooter(o)}`
      : `<div class="store-bar"><div class="container"><span>${String(logo())}</span><span class="store-bar-links"><a href="/">Marketplace</a> &middot; <a href="/rfq/new">RFQ</a> &middot; ${o.user ? `<a href="/account">${esc(o.user.username)}</a>` : '<a href="/login">Sign in</a>'}</span></div></div><main id="main">${body}</main>
<footer class="footer footer-slim"><div class="container footer-bottom" style="border:0;margin:0;padding:0"><span>Powered by <a href="/">B Luxury</a> &middot; Protected by Trade Assurance</span><span><a href="/help">Help</a> &middot; <a href="/privacy">Privacy</a> &middot; <a href="/terms">Terms</a> &middot; <a href="/apps">Get the app</a></span></div></footer>`;
  } else {
    inner = `<main id="main" style="flex:1">${body}</main>`;
  }
  const scripts = ['/js/market.js', ...(o.scripts || [])];
  const tc = brand || (app === 'admin' ? '#012d24' : '#0a5c4c');
  const brandCss = brand ? vendorPalette(brand) : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<script>${THEME_BOOT}</script><script src="/js/inapp.js"></script>
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="${tc}"><meta name="color-scheme" content="light dark"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
${o.csrf ? `<meta name="csrf" content="${esc(o.csrf)}">` : ''}${o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : ''}
${o.store
    ? `<link rel="manifest" href="/${esc(o.store.slug)}/manifest.webmanifest">
<link rel="icon" type="image/png" href="/${esc(o.store.slug)}/icons/192.png"><link rel="apple-touch-icon" href="/${esc(o.store.slug)}/icons/192.png"><meta name="apple-mobile-web-app-title" content="${esc(o.store.name)}">`
    : `<link rel="manifest" href="/manifest/${app}.webmanifest">
<link rel="icon" href="/icons/favicon-32.png" type="image/png" sizes="32x32"><link rel="apple-touch-icon" href="/icons/apple-touch-180.png">`}
<link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/pwa.css">
${brandCss}${str(o.head)}
</head><body class="chrome-${chrome} app-${app}${o.bodyClass ? ' ' + esc(o.bodyClass) : ''}" data-chrome="${chrome}"${o.user ? ' data-signed-in' : ''} data-app="${o.store ? 'store' : app}"${o.store ? ` data-store="${esc(o.store.slug)}" data-store-name="${esc(o.store.name)}"` : ''}>
<a class="sr-only" href="#main">Skip to content</a>
${inner}
<div id="toasts" role="status" aria-live="polite"></div>
<div class="cmp-tray" data-cmp-tray><div class="container"><div class="cmp-items" data-cmp-items></div><a class="btn btn-primary btn-sm" data-cmp-go href="/compare">Compare</a><button class="btn btn-sm" type="button" data-cmp-clear>Clear</button></div></div>
${scripts.map((s) => `<script src="${esc(s)}" defer></script>`).join('\n')}
<script src="/js/pwa.js" defer></script><script src="/js/auth.js" defer></script>${o.user ? '<script src="/js/live.js" defer></script>' : ''}
</body></html>`;
}
