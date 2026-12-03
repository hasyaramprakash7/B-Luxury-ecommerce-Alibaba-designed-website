// Public vendor storefront views (A3).
import { html, raw, esc, SafeHtml } from '../../lib/html';
import { layout } from '../layout';
import { productCard, imgUrl, ratingStars, icon, categoryIcon, type ProductCardData } from '../ui';
import type { SessionUser } from '../../types';

export interface StoreVendor {
  id: number; slug: string; company_name: string; tagline: string | null; description: string | null; country: string | null; city: string | null;
  year_established: number | null; employees: string | null; main_categories: string | null; business_type: string | null; logo_key: string | null; banner_key: string | null;
  verified: number; trade_assurance: number; response_hours: number | null; on_time_rate: number | null; rating: number | null; rating_count: number | null;
  revenue_range: string | null; certifications: string | null; theme_color: string | null; status: string; created_at: string;
}
export interface CatCount { slug: string; name: string; n: number }
export interface Ctx { v: StoreVendor; origin: string; csrf: string; user: SessionUser | null; cats: CatCount[]; productCount: number; customCount: number }

const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
/** Vendor accent, or null to use the platform emerald (legacy orange default counts as unset). */
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
/** Darken a vendor colour until white text on it reaches AA contrast (4.5:1). */
const readable = (h: string): string => { let c = h; for (let i = 0; i < 12 && 1.05 / (lum(c) + 0.05) < 4.5; i++) c = '#' + [1, 3, 5].map((k) => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.85).toString(16).padStart(2, '0')).join(''); return c; };
export const customAccent = (v: StoreVendor): string | null => (isHex(v.theme_color) && v.theme_color.toLowerCase() !== '#ff6a00' && v.theme_color.toLowerCase() !== '#0a5c4c' ? readable(v.theme_color) : null);
export const accent = (v: StoreVendor) => customAccent(v) ?? '#0a5c4c';
const years = (v: StoreVendor) => (v.year_established ? Math.max(0, new Date().getFullYear() - v.year_established) : 0);
const where = (v: StoreVendor) => [v.city, v.country].filter(Boolean).join(', ');
export const certsOf = (v: StoreVendor): string[] => { try { const a = JSON.parse(v.certifications || '[]'); return Array.isArray(a) ? a.map(String).filter(Boolean) : []; } catch { return []; } };
const mainCats = (v: StoreVendor) => (v.main_categories || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8);
const initial = (v: StoreVendor) => (v.company_name || '?').slice(0, 1).toUpperCase();

export type Tab = 'home' | 'products' | 'profile' | 'custom' | 'contact' | 'reviews';

function contactForm(c: Ctx, o: { productId?: number; subject?: string; placeholder?: string; button?: string; compact?: boolean } = {}): SafeHtml {
  return html`<form class="st-form" method="post" action="/messages/start">
    <input type="hidden" name="_csrf" value="${c.csrf}"><input type="hidden" name="vendor" value="${c.v.id}"><input type="hidden" name="vendor_id" value="${c.v.id}">
    ${o.productId ? html`<input type="hidden" name="product" value="${o.productId}">` : ''}
    <label><span>Subject</span><input name="subject" maxlength="140" value="${o.subject ?? ''}" placeholder="What are you looking for?" required></label>
    <label><span>Your message</span><textarea name="message" rows="${o.compact ? 4 : 6}" maxlength="3000" required placeholder="${o.placeholder ?? 'Tell the supplier your required products, quantity, and any customization details…'}"></textarea></label>
    <button class="btn btn-primary" type="submit">${o.button ?? 'Send inquiry'}</button>
    ${c.user ? '' : html`<p class="st-note">You will be asked to sign in to send your message.</p>`}
  </form>`;
}

function header(c: Ctx, tab: Tab, q = ''): SafeHtml {
  const v = c.v, b = '/' + v.slug;
  const yrs = years(v);
  const tabs: [Tab, string, string][] = [['home', b, 'Home'], ['products', b + '/products', 'Products'], ['profile', b + '/profile', 'Company profile'], ['custom', b + '/custom', 'Customized service'], ['reviews', b + '/reviews', 'Reviews'], ['contact', b + '/contact', 'Contact']];
  if (tab !== 'profile') return html`<div class="st-compact"><div class="container st-navrow"><nav class="st-nav" aria-label="Store"><div class="st-nav-links">${tabs.map(([k, href, label]) => html`<a href="${href}" class="${k === tab ? 'on' : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${label}</a>`)}</div></nav></div></div>`;
  return html`
  <div class="st-banner" ${v.banner_key ? raw(`style="background-image:url('${esc(imgUrl(v.banner_key))}')"`) : ''}><div class="st-banner-fade"></div></div>
  <header class="st-head"><div class="container st-head-in">
    <div class="st-logo">${v.logo_key ? html`<img src="${imgUrl(v.logo_key)}" alt="${v.company_name} logo">` : html`<span>${initial(v)}</span>`}</div>
    <div class="st-id">
      <h1 class="st-name">${v.company_name}</h1>
      <div class="st-badges">
        ${v.verified ? html`<span class="st-badge st-ver">${icon('check')}Verified supplier</span>` : ''}
        ${v.trade_assurance ? html`<span class="st-badge">${icon('shield')}Trade Assurance</span>` : ''}
        ${yrs ? html`<span class="st-badge">${yrs} yr${yrs > 1 ? 's' : ''}</span>` : ''}
        ${v.business_type ? html`<span class="st-badge">${v.business_type}</span>` : ''}
        ${where(v) ? html`<span class="st-badge">${icon('location')}${where(v)}</span>` : ''}
        ${v.rating ? html`<span class="st-badge">${ratingStars(v.rating, v.rating_count)}</span>` : ''}
      </div>
      ${mainCats(v).length ? html`<p class="st-main">Main products: ${mainCats(v).join(' · ')}</p>` : ''}
    </div>
    <div class="st-cta">
      <a class="btn btn-primary" href="${b}/contact">Contact supplier</a>
      <a class="btn btn-outline" href="/messages/start?vendor=${v.id}">${icon('msg')}Chat now</a>
    </div>
  </div>
  <div class="container st-navrow">
    <nav class="st-nav" aria-label="Store"><div class="st-nav-links">${tabs.map(([k, href, label]) => html`<a href="${href}" class="${k === tab ? 'on' : ''}" ${k === tab ? raw('aria-current="page"') : ''}>${label}</a>`)}</div></nav>
  </div></header>`;
}

export function shell(c: Ctx, o: { tab: Tab; title: string; description?: string; body: SafeHtml; q?: string; canonicalPath?: string }): string {
  const v = c.v, url = c.origin + (o.canonicalPath ?? '/' + v.slug);
  const desc = (o.description || v.tagline || v.description || `Shop ${v.company_name}`).replace(/\s+/g, ' ').slice(0, 200);
  const img = v.banner_key ? c.origin + imgUrl(v.banner_key) : v.logo_key ? c.origin + imgUrl(v.logo_key) : '';
  const head = raw(`<link rel="stylesheet" href="/css/store.css">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(v.company_name)}"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">${img ? `<meta property="og:image" content="${esc(img)}">` : ''}
<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">`);
  const ca = customAccent(v);
  const body = html`<div class="st" ${ca ? raw(`style="--brand:${esc(ca)};--st-accent:${esc(ca)}"`) : ''}>${header(c, o.tab, o.q)}<div class="container st-body">${o.body}</div></div>`;
  return layout({ title: o.title, description: desc, body, user: c.user, csrf: c.csrf, chrome: 'store', themeColor: customAccent(v) ?? undefined, store: { slug: v.slug, name: v.company_name, logo: v.logo_key ? imgUrl(v.logo_key) : null }, head, canonical: url, scripts: ['/js/seller.js'] });
}

function sidebar(c: Ctx, active = ''): SafeHtml {
  const b = '/' + c.v.slug;
  return html`<aside class="st-side" aria-label="Product categories"><h2>Product categories</h2>
    <ul><li><a href="${b}/products" class="${active ? '' : 'on'}"><span class="st-cat">${icon('grid')}All products</span> <em>${c.productCount}</em></a></li>
    ${c.cats.map((k) => html`<li><a href="${b}/products/${k.slug}" class="${k.slug === active ? 'on' : ''}"><span class="st-cat">${categoryIcon(k.slug)}${k.name}</span> <em>${k.n}</em></a></li>`)}</ul>
    <a class="btn btn-primary btn-block" href="${b}/contact">Contact supplier</a></aside>`;
}

const grid = (ps: ProductCardData[], slug: string) => html`<div class="st-grid">${ps.map((p) => productCard(p, { store: slug }))}</div>`;

const pgrid = (ps: ProductCardData[], slug: string) => html`<div class="pgrid">${ps.map((p) => productCard(p, { store: slug }))}</div>`;
const sHead = (title: string, href?: string, label = 'View more') => html`<div class="section-head"><h2>${title}</h2>${href ? html`<a href="${href}">${label} &rsaquo;</a>` : ''}</div>`;

/** Store home: same look and flow as the B Luxury front page, but only this vendor's brand, categories and products. */
export function homePage(c: Ctx, featured: ProductCardData[], newest: ProductCardData[], custom: ProductCardData[] = []): string {
  const v = c.v, b = '/' + v.slug, certs = certsOf(v), u = c.user;
  // the big home card uses the vendor's chosen colour (B Luxury emerald when none is set)
  const ca = customAccent(v), dark = ca ? `color-mix(in srgb,${ca} 70%,#000)` : '';
  const shade = ca ? `linear-gradient(135deg,color-mix(in srgb,${dark} 88%,transparent),color-mix(in srgb,${ca} 58%,transparent))` : 'linear-gradient(135deg,rgba(1,45,36,.82),rgba(3,60,47,.55))';
  const bg = v.banner_key ? ` style="background-image:${shade},url('${esc(imgUrl(v.banner_key))}');background-size:cover;background-position:center"`
    : ca ? ` style="background:radial-gradient(circle at 88% 12%,rgba(241,197,108,.30) 0,transparent 42%),linear-gradient(135deg,${dark} 0%,${ca} 100%)"` : '';
  const body = html`
  ${v.banner_key ? html`<a class="top-banner" href="${b}/products" aria-label="${v.company_name}: shop all products"><img src="${imgUrl(v.banner_key)}" alt="" fetchpriority="high"></a>` : ''}
  <section class="hero" aria-label="Featured">
    <div class="hero-banner"${raw(bg)}>
      <span class="hero-eyebrow">${v.business_type ?? 'Official store'}${where(v) ? ' · ' + where(v) : ''}</span>
      <h1 class="${v.tagline ? '' : 'st-gold-name'}">${v.tagline || v.company_name}</h1>
      ${v.description ? html`<p>${v.description.slice(0, 200)}${v.description.length > 200 ? '…' : ''}</p>` : ''}
      <form class="hero-search" action="${b}/products" method="get"><input type="search" name="q" placeholder="Search ${v.company_name}" aria-label="Search this store" enterkeyhint="search"><button type="submit">Search</button></form>
      <div class="row"><a class="btn btn-lg st-shop" href="${b}/products">Shop all products</a><a class="btn btn-outline btn-lg" href="${b}/x/messages/start?vendor=${v.id}">${icon('msg')} Chat now</a></div>
      <div class="hero-pills">${v.trade_assurance ? html`<span>${icon('shield')} Escrow protected</span>` : ''}${v.verified ? html`<span>${icon('badge-check')} Verified supplier</span>` : ''}<span>${icon('truck')} Tracked delivery</span></div>
    </div>
    <aside class="hero-side">
      <div class="card">
        ${u ? html`<div class="welcome"><span class="avatar">${(u.full_name || u.username).charAt(0).toUpperCase()}</span><div><b>Hi, ${u.full_name || u.username}</b><div class="small muted">Welcome back</div></div></div>
          <div class="row"><a class="btn btn-sm" href="${b}/x/orders">Orders</a><a class="btn btn-sm" href="${b}/x/messages">Messages</a><a class="btn btn-sm" href="${b}/x/wishlist">Wishlist</a></div>`
        : html`<div class="welcome"><span class="avatar">${initial(v)}</span><div><b>Welcome to ${v.company_name}</b><div class="small muted">Join to chat, order and track</div></div></div>
          <div class="row"><a class="btn btn-primary btn-sm" href="${b}/x/signup?next=${encodeURIComponent(b)}">Create account</a><a class="btn btn-outline btn-sm" href="${b}/x/login?next=${encodeURIComponent(b)}">Sign in</a></div>`}
      </div>
      <div class="card"><div class="panel-title">${icon('msg')} Talk to us</div><p class="small muted">Ask for samples, custom branding or bulk pricing.</p><a class="btn btn-outline btn-sm" href="${b}/contact">Send an inquiry</a></div>
      ${v.rating ? html`<div class="card"><div class="panel-title">${icon('badge-check')} Rated by buyers</div><div>${ratingStars(v.rating, v.rating_count)}</div><a class="btn btn-sm" href="${b}/reviews" style="margin-top:8px">Read reviews</a></div>` : ''}
    </aside>
  </section>

  <section class="trust-strip" aria-label="Why buy here">
    <div>${icon('shield')}<p style="margin:0"><b>Secure payments</b><span>Escrow until delivery</span></p></div>
    <div>${icon('badge-check')}<p style="margin:0"><b>${v.verified ? 'Verified supplier' : 'Trusted supplier'}</b><span>${years(v) ? years(v) + ' years in business' : 'Official store'}</span></p></div>
    <div>${icon('truck')}<p style="margin:0"><b>Tracked shipping</b><span>${v.on_time_rate ? Math.round(v.on_time_rate) + '% on-time' : 'Factory to your door'}</span></p></div>
    <div>${icon('msg')}<p style="margin:0"><b>Fast replies</b><span>${v.response_hours != null ? 'Within ' + Math.round(v.response_hours) + 'h' : 'Chat any time'}</span></p></div>
  </section>

  ${c.cats.length ? html`<section class="section">${sHead('Shop by category', b + '/products', 'All products')}
    <div class="cat-icons">${c.cats.slice(0, 20).map((k) => html`<a class="cat-ic" href="${b}/products/${k.slug}"><span class="ci">${categoryIcon(k.slug)}</span><span>${k.name}</span></a>`)}</div></section>` : ''}

  <section class="section">${sHead('Best sellers', b + '/products?sort=popular')}
    ${featured.length ? pgrid(featured, v.slug) : html`<div class="st-empty">${icon('box')}<p>New products are coming soon.</p></div>`}</section>
  ${newest.length ? html`<section class="section">${sHead('New arrivals', b + '/products?sort=new')}${pgrid(newest, v.slug)}</section>` : ''}
  ${custom.length ? html`<section class="section">${sHead('Customizable products', b + '/custom', 'See all')}${pgrid(custom, v.slug)}</section>` : ''}
  ${certs.length ? html`<section class="section">${sHead('Certificates')}<ul class="st-certs">${certs.map((x) => html`<li><span aria-hidden="true">${icon('badge-check')}</span>${x}</li>`)}</ul></section>` : ''}
  <section class="section st-about">${sHead('About ' + v.company_name, b + '/profile', 'Full profile')}<p>${(v.description || 'No company description yet.').slice(0, 500)}</p></section>`;
  return shell(c, { tab: 'home', title: v.company_name, body });
}

export function productsPage(c: Ctx, o: { products: ProductCardData[]; total: number; page: number; pages: number; q: string; sort: string; category?: { slug: string; name: string } | null; similar?: boolean }): string {
  const v = c.v, b = '/' + v.slug;
  const base = b + '/products' + (o.category ? '/' + o.category.slug : '');
  const link = (p: number) => { const u = new URLSearchParams(); if (o.q) u.set('q', o.q); if (o.sort && o.sort !== 'popular') u.set('sort', o.sort); if (p > 1) u.set('page', String(p)); const s = u.toString(); return base + (s ? '?' + s : ''); };
  const pg: SafeHtml[] = [];
  if (o.pages > 1) {
    if (o.page > 1) pg.push(html`<a href="${link(o.page - 1)}">‹ Prev</a>`);
    for (let p = Math.max(1, o.page - 2); p <= Math.min(o.pages, o.page + 2); p++) pg.push(html`<a href="${link(p)}" class="${p === o.page ? 'on' : ''}">${p}</a>`);
    if (o.page < o.pages) pg.push(html`<a href="${link(o.page + 1)}">Next ›</a>`);
  }
  const sorts: [string, string][] = [['popular', 'Best selling'], ['new', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']];
  const body = html`
  <nav class="st-crumb" aria-label="Breadcrumb"><a href="${b}">Home</a> › <a href="${b}/products">Products</a>${o.category ? html` › <span>${o.category.name}</span>` : ''}</nav>
  <div class="st-cols">${sidebar(c, o.category?.slug ?? '')}
    <div class="st-content">
      <div class="st-toolbar"><h2>${o.category ? o.category.name : 'All products'} <small>${o.total} item${o.total === 1 ? '' : 's'}${o.q ? (o.similar ? html` similar to “${o.q}”` : html` for “${o.q}”`) : ''}</small></h2>
        <form method="get" action="${base}" class="st-sort"><input type="hidden" name="q" value="${o.q}"><label>Sort <select name="sort" onchange="this.form.submit()">${sorts.map(([k, l]) => html`<option value="${k}" ${o.sort === k ? raw('selected') : ''}>${l}</option>`)}</select></label><noscript><button class="btn btn-sm">Apply</button></noscript></form></div>
      ${o.products.length ? grid(o.products, c.v.slug) : html`<div class="st-empty">${icon('search')}<h3>No products found</h3><p>Try another keyword or <a href="${b}/products">browse all products</a>.</p></div>`}
      ${pg.length ? html`<nav class="st-pager" aria-label="Pagination">${pg}</nav>` : ''}
    </div></div>`;
  return shell(c, { tab: 'products', title: `${o.category ? o.category.name + ' · ' : ''}Products — ${v.company_name}`, body, q: o.q, canonicalPath: base });
}

export function profilePage(c: Ctx): string {
  const v = c.v, certs = certsOf(v);
  const rows: [string, unknown][] = [['Business type', v.business_type], ['Location', where(v)], ['Year established', v.year_established], ['Employees', v.employees], ['Annual revenue', v.revenue_range], ['Main products', mainCats(v).join(', ')], ['Response time', v.response_hours != null ? `≤ ${Math.round(v.response_hours)} hours` : ''], ['On-time delivery', v.on_time_rate ? `${Math.round(v.on_time_rate)}%` : ''], ['Trade Assurance', v.trade_assurance ? 'Supported' : ''], ['Member since', v.created_at?.slice(0, 10)]];
  const body = html`<div class="st-cols">${sidebar(c)}<div class="st-content">
    <section class="st-card"><h2>Company overview</h2><div class="st-prose">${(v.description || 'This supplier has not added a company description yet.').split(/\n{2,}/).map((p) => html`<p>${p}</p>`)}</div></section>
    <section class="st-card"><h2>Company details</h2><dl class="st-dl">${rows.filter(([, val]) => val).map(([k, val]) => html`<div><dt>${k}</dt><dd>${String(val)}</dd></div>`)}</dl></section>
    ${certs.length ? html`<section class="st-card"><h2>Certificates</h2><ul class="st-certs">${certs.map((x) => html`<li><span aria-hidden="true">${icon('badge-check')}</span>${x}</li>`)}</ul></section>` : ''}
    <section class="st-card"><h2>Get in touch</h2><a class="btn btn-primary" href="/${v.slug}/contact">Contact supplier</a></section>
  </div></div>`;
  return shell(c, { tab: 'profile', title: `Company profile — ${v.company_name}`, body, canonicalPath: `/${v.slug}/profile` });
}

export function customPage(c: Ctx, custom: ProductCardData[]): string {
  const v = c.v, b = '/' + v.slug;
  const services = [['tag', 'Custom logo & branding', 'Print or engrave your logo, choose colors and brand packaging.'], ['edit', 'OEM / ODM', 'Build to your drawings or pick from our designs and make them yours.'], ['box', 'Packaging design', 'Retail boxes, inserts, labels and barcodes made to your spec.'], ['badge-check', 'Samples first', 'Order a sample to validate quality before you commit to volume.']];
  const body = html`<div class="st-cols">${sidebar(c)}<div class="st-content">
    <section class="st-card"><h2>Customized service</h2><p class="st-lead">${v.company_name} offers customization for ${c.customCount ? `${c.customCount} product${c.customCount > 1 ? 's' : ''}` : 'selected orders'}. Tell us what you need and we will reply with a quote.</p>
      <div class="st-svc">${services.map(([i, t, d]) => html`<div><span class="st-svc-ic" aria-hidden="true">${icon(i)}</span><b>${t}</b><p>${d}</p></div>`)}</div></section>
    ${custom.length ? html`<section><div class="st-sec-h"><h2>Customizable products</h2><a href="${b}/products">All products</a></div>${grid(custom, c.v.slug)}</section>` : ''}
    <section class="st-card" id="inquiry"><h2>Send a customization inquiry</h2>${contactForm(c, { subject: 'Customization inquiry', placeholder: 'Describe the product, quantity, logo/packaging requirements and your target price…', button: 'Request a quote' })}</section>
  </div></div>`;
  return shell(c, { tab: 'custom', title: `Customized service — ${v.company_name}`, body, canonicalPath: `/${v.slug}/custom` });
}

export function contactPage(c: Ctx, sent = false): string {
  const v = c.v;
  const body = html`<div class="st-cols">${sidebar(c)}<div class="st-content st-two">
    <section class="st-card"><h2>Contact supplier</h2>${contactForm(c)}</section>
    <section class="st-card"><h2>${v.company_name}</h2><dl class="st-dl">
      ${where(v) ? html`<div><dt>Location</dt><dd>${where(v)}</dd></div>` : ''}${v.business_type ? html`<div><dt>Business type</dt><dd>${v.business_type}</dd></div>` : ''}
      ${v.response_hours != null ? html`<div><dt>Avg. response</dt><dd>≤ ${Math.round(v.response_hours)} hours</dd></div>` : ''}${v.employees ? html`<div><dt>Staff</dt><dd>${v.employees}</dd></div>` : ''}</dl>
      <a class="btn btn-outline btn-block" href="/messages/start?vendor=${v.id}">${icon('msg')}Chat now</a>
      <p class="st-note">Messages are delivered inside B Luxury so your conversation stays protected by Trade Assurance.</p></section>
  </div></div>`;
  return shell(c, { tab: 'contact', title: `Contact — ${v.company_name}`, body, canonicalPath: `/${v.slug}/contact` });
}

export interface ReviewRow { rating: number; body: string | null; created_at: string; product_id: number; product: string; author: string }
export function reviewsPage(c: Ctx, o: { rows: ReviewRow[]; total: number; avg: number; page: number; pages: number }): string {
  const v = c.v, base = `/${v.slug}/reviews`;
  const body = html`<div class="st-cols">${sidebar(c)}<div class="st-content">
    <section class="st-card"><h2>Customer reviews</h2>
      <div class="st-rev-sum"><b>${o.total ? o.avg.toFixed(1) : '—'}</b><div>${ratingStars(o.avg, o.total)}<small>${o.total} review${o.total === 1 ? '' : 's'}</small></div></div>
      ${o.rows.length ? html`<ul class="st-rev">${o.rows.map((r) => html`<li><div class="st-rev-h"><b>${r.author}</b>${ratingStars(r.rating)}<time>${r.created_at.slice(0, 10)}</time></div>${r.body ? html`<p>${r.body}</p>` : ''}<a class="st-rev-p" href="/p/${r.product_id}">${r.product}</a></li>`)}</ul>` : html`<div class="st-empty">${icon('star')}<p>No reviews yet.</p></div>`}
      ${o.pages > 1 ? html`<nav class="st-pager">${Array.from({ length: o.pages }, (_, i) => i + 1).slice(0, 10).map((p) => html`<a href="${base}?page=${p}" class="${p === o.page ? 'on' : ''}">${p}</a>`)}</nav>` : ''}
    </section></div></div>`;
  return shell(c, { tab: 'reviews', title: `Reviews — ${v.company_name}`, body, canonicalPath: base });
}

export function unavailablePage(user: SessionUser | null, csrf: string): string {
  return layout({ title: 'Store unavailable', user, csrf, chrome: 'market', body: html`<div class="container-narrow st-unavail"><h1>This store is unavailable</h1><p>The supplier you are looking for is not accepting visitors right now.</p><p><a class="btn btn-primary" href="/suppliers">Browse other suppliers</a></p></div>` });
}
