// Seller center shared view helpers (A3).
import { html, esc, raw, SafeHtml } from '../../lib/html';
import { layout } from '../layout';
import { icon } from '../ui';
import { approvalBanner } from '../admin/banner';
import type { SessionUser } from '../../types';

export interface VendorRow {
  id: number; user_id: number; slug: string; company_name: string; tagline: string | null; description: string | null;
  country: string | null; city: string | null; year_established: number | null; employees: string | null;
  main_categories: string | null; business_type: string | null; logo_key: string | null; banner_key: string | null;
  verified: number; trade_assurance: number; response_hours: number | null; on_time_rate: number | null;
  rating: number | null; rating_count: number | null; revenue_range: string | null; certifications: string | null;
  theme_color: string | null; status: string; created_at: string;
  approval_status?: string | null; approval_note?: string | null;
}

export const isApproved = (v: Pick<VendorRow, 'approval_status'>) => (v.approval_status ?? 'approved') === 'approved';

export const mediaUrl = (key: string | null | undefined) => (key ? '/media/' + String(key).split('/').map(encodeURIComponent).join('/') : '');
export const cents = (v: number | null | undefined) => (v == null ? '' : (v / 100).toFixed(2));
export const money = (v: number | null | undefined) => (v == null ? '' : '$' + (v / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
export const safeKey = (s: unknown): string | null => (typeof s === 'string' && /^[A-Za-z0-9._\/-]{1,255}$/.test(s) && !s.includes('..') ? s : null);

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

export const NAV = [
  { id: 'dashboard', href: '/seller', label: 'Dashboard', icon: 'dash' },
  { id: 'products', href: '/seller/products', label: 'Products', icon: 'box' },
  { id: 'orders', href: '/seller/orders', label: 'Orders', icon: 'truck' },
  { id: 'rfq', href: '/seller/rfq', label: 'RFQ requests', icon: 'doc' },
  { id: 'inquiries', href: '/seller/inquiries', label: 'Inquiries', icon: 'inbox' },
  { id: 'store', href: '/seller/store', label: 'My store', icon: 'store' },
  { id: 'analytics', href: '/seller/analytics', label: 'Analytics', icon: 'chart' },
] as const;

export interface PageOpts {
  title: string; active: string; vendor: VendorRow; user: SessionUser | null; csrf: string;
  body: SafeHtml; flash?: { ok?: string; err?: string }; badges?: Record<string, number>; wide?: boolean;
}

export function sellerPage(o: PageOpts): string {
  const body = html`
  <div class="sc-main${o.wide ? ' sc-wide' : ''}">
    ${approvalBanner(o.vendor, { resubmitCsrf: o.csrf })}
    ${o.flash?.ok ? html`<div class="sc-alert sc-ok" role="status" data-flash="ok">${icon('check')}<span>${o.flash.ok}</span></div>` : ''}
    ${o.flash?.err ? html`<div class="sc-alert sc-err" role="alert">${icon('shield')}<span>${o.flash.err}</span></div>` : ''}
    ${o.body}
  </div>`;
  return layout({
    title: o.title + ' · Seller Center', body, user: o.user, csrf: o.csrf, chrome: 'seller', active: o.active,
    head: raw('<link rel="stylesheet" href="/css/seller.css">'), scripts: ['/js/seller.js'],
  });
}

export const csrfInput = (csrf: string) => html`<input type="hidden" name="_csrf" value="${csrf}">`;

export function statusBadge(s: string) {
  return html`<span class="sc-pill st-${s}">${s}</span>`;
}

export function pager(base: string, page: number, pages: number, params: Record<string, string>): SafeHtml {
  if (pages <= 1) return html``;
  const link = (p: number, label: string, cls = '') => {
    const q = new URLSearchParams({ ...params, page: String(p) });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    return html`<a class="sc-pg ${cls}" href="${base}?${q.toString()}">${label}</a>`;
  };
  const items: SafeHtml[] = [];
  if (page > 1) items.push(link(page - 1, '‹ Prev'));
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) items.push(link(p, String(p), p === page ? 'is-cur' : ''));
  if (page < pages) items.push(link(page + 1, 'Next ›'));
  return html`<nav class="sc-pager" aria-label="Pagination">${items}</nav>`;
}

/** Image uploader widget. Hidden inputs named `name` carry R2 keys in order. Tap to pick on mobile, drag & drop on desktop. */
export function imageUploader(name: string, keys: string[], opts: { multi: boolean; label: string; hint?: string; csrf: string }): SafeHtml {
  return html`
  <div class="img-uploader" data-name="${name}" data-multi="${opts.multi ? '1' : '0'}" data-csrf="${opts.csrf}">
    <label class="up-drop" tabindex="0">
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" ${opts.multi ? raw('multiple') : ''} class="up-file">
      <span class="up-ico" aria-hidden="true">${icon('upload')}</span>
      <strong>${opts.label}</strong>
      <small class="up-hint-touch">${opts.hint ?? 'Tap to choose photos'}</small>
      <small class="up-hint-mouse">${opts.hint ?? 'Drag & drop images here or click to browse'}</small>
    </label>
    <div class="up-prog" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <ul class="up-list">${keys.map((k) => html`<li class="up-item" draggable="true" data-key="${k}"><img src="${mediaUrl(k)}" alt=""><input type="hidden" name="${name}" value="${k}"><span class="up-tag">Cover</span><div class="up-act"><button type="button" class="up-l" title="Move left" aria-label="Move left">‹</button><button type="button" class="up-r" title="Move right" aria-label="Move right">›</button><button type="button" class="up-x" title="Remove" aria-label="Remove">${icon('close')}</button></div></li>`)}</ul>
    <p class="up-status" role="status"></p>
  </div>`;
}

export { html, esc, raw, SafeHtml };
