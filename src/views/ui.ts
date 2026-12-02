// A2 owns. Reusable server-side components shared by all agents.
import { html, raw, SafeHtml, esc } from '../lib/html';
import { usd } from '../types';
export { usd };

/** R2 key -> public URL. Falls back to a placeholder. Absolute/rooted URLs are passed through. */
export function imgUrl(key?: string | null): string {
  if (!key) return '/img/placeholder.svg';
  if (/^(https?:)?\/\//.test(key) || key.startsWith('/')) return key;
  return '/media/' + key.split('/').map(encodeURIComponent).join('/');
}

export function slugText(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
export const productUrl = (p: { id: number; slug?: string | null; title?: string }) =>
  `/p/${p.id}/${p.slug || slugText(p.title || '') || 'item'}`;

const ICONS: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
  box: '<path d="m3 7 9-4 9 4v10l-9 4-9-4z"/><path d="m3 7 9 4 9-4M12 11v10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  home: '<path d="m3 11 9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  heart: '<path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.2 7.8 8 9 4.8-1.2 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  truck: '<path d="M2 6h11v10H2zM13 9h4l4 4v3h-8"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  factory: '<path d="M3 21V10l6 4V10l6 4V6h3v15z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16v-5M13 16V8M18 16v-8"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  store: '<path d="M4 9 5.5 4h13L20 9M4 9h16v11H4zM4 9a3 3 0 0 0 5.3 1.9A3 3 0 0 0 12 12a3 3 0 0 0 2.7-1.1A3 3 0 0 0 20 9"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  scale: '<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  dash: '<rect x="3" y="3" width="8" height="10" rx="1.5"/><rect x="13" y="3" width="8" height="6" rx="1.5"/><rect x="13" y="11" width="8" height="10" rx="1.5"/><rect x="3" y="15" width="8" height="6" rx="1.5"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
};
/** Inline SVG icon (trusted markup). */
export function icon(name: string, cls = ''): SafeHtml {
  return raw(`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`);
}

/** Star rating (0-5) with optional count. */
export function ratingStars(r: number | null | undefined, count?: number | null): SafeHtml {
  const v = Math.max(0, Math.min(5, Number(r) || 0));
  return html`<span class="rating" title="${v.toFixed(1)} / 5"><span class="stars"><i style="--w:${(v / 5 * 100).toFixed(0)}%"></i></span>${v > 0 ? html`<b>${v.toFixed(1)}</b>` : html`<span>New</span>`}${count ? html`<span>(${count})</span>` : ''}</span>`;
}

export interface Tier { min_qty: number; max_qty: number | null; price: number }
/** Tiered price table. JS (market.js) highlights the active tier for the qty input `[data-qty]`. */
export function priceTierTable(tiers: Tier[], unit = 'piece', fallback?: { price: number; moq: number }): SafeHtml {
  let ts = [...tiers].sort((a, b) => a.min_qty - b.min_qty);
  if (!ts.length && fallback) ts = [{ min_qty: fallback.moq, max_qty: null, price: fallback.price }];
  const label = (t: Tier, i: number) =>
    t.max_qty ? `${t.min_qty} - ${t.max_qty} ${unit}s` : (i === 0 && ts.length === 1 ? `≥ ${t.min_qty} ${unit}s` : `≥ ${t.min_qty} ${unit}s`);
  return html`<div class="tier-table" data-tiers="${JSON.stringify(ts.map((t) => [t.min_qty, t.max_qty, t.price]))}">${ts.map((t, i) =>
    html`<div class="tier" data-min="${t.min_qty}" data-max="${t.max_qty ?? ''}" data-price="${t.price}"><div class="t-price">${usd(t.price)}</div><div class="t-range">${label(t, i)}</div></div>`)}</div>`;
}

/** Price to show on cards: "$1.20 - $2.40" or single price, plus old price. */
export function priceRange(lo: number, hi?: number | null, old?: number | null): SafeHtml {
  return html`<span class="price"><span class="price-now">${usd(lo)}${hi && hi > lo ? ` - ${usd(hi)}` : ''}</span>${old && old > lo ? html`<span class="price-old">${usd(old)}</span>` : ''}</span>`;
}

export function breadcrumb(items: { label: string; href?: string }[]): SafeHtml {
  return html`<nav class="crumbs" aria-label="Breadcrumb">${items.map((it, i) =>
    html`${i ? html`<span class="sep">/</span>` : ''}${it.href ? html`<a href="${it.href}">${it.label}</a>` : html`<span aria-current="page">${it.label}</span>`}`)}</nav>`;
}

export function pageUrl(baseUrl: string, page: number): string {
  const u = baseUrl.replace(/([?&])page=\d+&?/, '$1').replace(/[?&]$/, '');
  return u + (u.includes('?') ? '&' : '?') + 'page=' + page;
}
export function pagination(o: { page: number; pages: number; baseUrl: string }): SafeHtml {
  const { page, pages, baseUrl } = o;
  if (pages <= 1) return raw('');
  const nums: (number | '…')[] = [];
  for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return html`<nav class="pagination" aria-label="Pagination">${page > 1 ? html`<a href="${pageUrl(baseUrl, page - 1)}" rel="prev">‹ Prev</a>` : html`<span class="disabled">‹ Prev</span>`}${nums.map((n) =>
    n === '…' ? html`<span class="gap">…</span>` : n === page ? html`<span class="current" aria-current="page">${n}</span>` : html`<a href="${pageUrl(baseUrl, n)}">${n}</a>`)}${page < pages ? html`<a href="${pageUrl(baseUrl, page + 1)}" rel="next">Next ›</a>` : html`<span class="disabled">Next ›</span>`}</nav>`;
}

export function emptyState(title: string, message = '', cta?: { href: string; label: string }, ic = 'box'): SafeHtml {
  return html`<div class="empty">${icon(ic)}<h3>${title}</h3>${message ? html`<p>${message}</p>` : ''}${cta ? html`<a class="btn btn-primary" href="${cta.href}">${cta.label}</a>` : ''}</div>`;
}

/** Fields a product card needs. Use PRODUCT_CARD_SELECT (+ FROM/JOIN) to fetch them. */
export interface ProductCardData {
  id: number; title: string; slug?: string | null;
  base_price: number; max_price?: number | null; old_price?: number | null;
  moq: number; unit?: string | null; sold_count?: number | null;
  rating?: number | null; rating_count?: number | null;
  image_key?: string | null;
  vendor_id?: number; vendor_name?: string | null; vendor_slug?: string | null;
  vendor_verified?: number | null; vendor_country?: string | null; vendor_year?: number | null; vendor_ta?: number | null;
  customizable?: number | null; instant_order?: number | null; lead_time_days?: number | null;
}
/** SELECT list for ProductCardData. Use: `SELECT ${PRODUCT_CARD_SELECT} FROM products p JOIN vendors v ON v.id=p.vendor_id WHERE p.status='active' AND v.status='active'` */
export const PRODUCT_CARD_SELECT = `p.id, p.title, p.slug, p.base_price, p.old_price, p.moq, p.unit, p.sold_count, p.rating, p.rating_count,
  p.customizable, p.instant_order, p.lead_time_days, p.vendor_id,
  (SELECT MAX(price) FROM price_tiers t WHERE t.product_id=p.id) AS max_price,
  (SELECT r2_key FROM product_images i WHERE i.product_id=p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key,
  v.company_name AS vendor_name, v.slug AS vendor_slug, v.verified AS vendor_verified, v.country AS vendor_country,
  v.year_established AS vendor_year, v.trade_assurance AS vendor_ta`;
export const PRODUCT_CARD_FROM = `FROM products p JOIN vendors v ON v.id=p.vendor_id`;
export const PRODUCT_VISIBLE = `p.status='active' AND v.status='active'`;

export function productCard(p: ProductCardData, o: { compare?: boolean; eager?: boolean } = {}): SafeHtml {
  const href = productUrl(p);
  const off = p.old_price && p.old_price > p.base_price ? Math.round((1 - p.base_price / p.old_price) * 100) : 0;
  const years = p.vendor_year ? Math.max(0, new Date().getFullYear() - p.vendor_year) : 0;
  return html`<article class="pcard">
  <a class="pcard-img" href="${href}" tabindex="-1" aria-hidden="true"><img ${o.eager ? raw('') : raw('loading="lazy"')} src="${imgUrl(p.image_key)}" alt="${p.title}" width="400" height="400">${off ? html`<span class="pcard-tag">-${off}%</span>` : ''}</a>
  <button class="pcard-wish" type="button" data-wish="${p.id}" aria-label="Add to wishlist">${icon('heart')}</button>
  <div class="pcard-body">
    <a class="pcard-title" href="${href}">${p.title}</a>
    ${priceRange(p.base_price, p.max_price && p.max_price !== p.base_price ? Math.max(p.max_price, p.base_price) : null, p.old_price)}
    <div class="pcard-meta"><span class="moq">Min. order: ${p.moq} ${p.unit || 'piece'}${p.moq > 1 ? 's' : ''}</span>${p.sold_count ? html`<span class="sold">${p.sold_count.toLocaleString('en-US')} sold</span>` : ''}</div>
    ${p.rating ? html`<div>${ratingStars(p.rating, p.rating_count)}</div>` : ''}
    ${p.vendor_name ? html`<a class="pcard-sup" href="/${p.vendor_slug}">${p.vendor_verified ? html`<span class="verified" title="Verified supplier">${icon('check')}</span> ` : ''}${p.vendor_name}${years ? ` · ${years} yrs` : ''}${p.vendor_country ? ` · ${p.vendor_country}` : ''}</a>` : ''}
    <div class="pcard-meta">${p.vendor_ta ? html`<span class="ta-badge">${icon('shield')} Trade Assurance</span>` : ''}${p.instant_order ? html`<span class="badge badge-brand">Instant order</span>` : ''}</div>
    <div class="pcard-actions"><a class="btn btn-outline btn-sm" href="/messages/start?vendor=${p.vendor_id ?? ''}&amp;product=${p.id}">Chat now</a></div>
    ${o.compare ? html`<label class="cmp"><input type="checkbox" data-compare="${p.id}" data-title="${p.title}"> Compare</label>` : ''}
  </div>
</article>`;
}

export interface SupplierCardData {
  id: number; slug: string; company_name: string; logo_key?: string | null; country?: string | null; city?: string | null;
  year_established?: number | null; verified?: number | null; trade_assurance?: number | null;
  rating?: number | null; rating_count?: number | null; response_hours?: number | null; on_time_rate?: number | null;
  main_categories?: string | null; business_type?: string | null; employees?: string | null;
  product_count?: number | null; thumbs?: (string | null)[];
}
export function supplierCard(v: SupplierCardData): SafeHtml {
  const years = v.year_established ? Math.max(0, new Date().getFullYear() - v.year_established) : 0;
  return html`<article class="scard">
  <div class="scard-head"><a class="scard-logo" href="/${v.slug}">${v.logo_key ? html`<img loading="lazy" src="${imgUrl(v.logo_key)}" alt="">` : (v.company_name || '?').charAt(0).toUpperCase()}</a>
    <div class="grow"><a class="scard-title" href="/${v.slug}">${v.company_name}</a>
      <div class="scard-facts">${v.verified ? html`<span class="verified">${icon('check')} Verified</span>` : ''}${v.trade_assurance ? html`<span class="ta-badge">${icon('shield')} Trade Assurance</span>` : ''}</div></div></div>
  <div class="scard-facts">${v.business_type ? html`<span>${v.business_type}</span>` : ''}${years ? html`<span>${years} yrs</span>` : ''}${v.country ? html`<span>${[v.city, v.country].filter(Boolean).join(', ')}</span>` : ''}${v.employees ? html`<span>${v.employees} staff</span>` : ''}</div>
  <div class="scard-facts">${ratingStars(v.rating, v.rating_count)}${v.response_hours != null ? html`<span>Response ≤${Math.round(v.response_hours)}h</span>` : ''}${v.on_time_rate ? html`<span>On-time ${Math.round(v.on_time_rate)}%</span>` : ''}</div>
  ${v.main_categories ? html`<div class="small muted">Main: ${v.main_categories}</div>` : ''}
  ${v.thumbs && v.thumbs.length ? html`<div class="scard-thumbs">${v.thumbs.slice(0, 3).map((t) => html`<img loading="lazy" src="${imgUrl(t)}" alt="">`)}</div>` : ''}
  <div class="row"><a class="btn btn-outline btn-sm" href="/${v.slug}">Visit store</a><a class="btn btn-sm" href="/messages/start?vendor=${v.id}">Contact</a></div>
</article>`;
}

/** Trade-assurance blurb used in several pages. */
export const TA_POINTS = ['Secure payment held in escrow', 'Refund if goods are not shipped on time', 'Refund for quality issues or short shipments', 'Dedicated dispute resolution'];

export { html, raw, esc };
