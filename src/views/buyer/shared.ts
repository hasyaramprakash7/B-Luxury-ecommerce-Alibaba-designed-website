// A4: shared view helpers for buyer pages.
import { html, raw, SafeHtml } from '../../lib/html';
import { icon } from '../ui';
export { icon };

export const csrfField = (t: string) => html`<input type="hidden" name="_csrf" value="${t}">`;
export const mediaUrl = (key: string | null | undefined) => (key ? '/media/' + key.split('/').map(encodeURIComponent).join('/') : '');
export const thumb = (key: string | null | undefined, alt = '') =>
  key ? html`<img class="b-thumb" src="${mediaUrl(key)}" alt="${alt}" loading="lazy">` : html`<span class="b-thumb b-noimg" aria-hidden="true"></span>`;

export function flash(msg?: string | null, kind: 'ok' | 'err' = 'ok'): SafeHtml {
  if (!msg) return raw('');
  return html`<div class="alert ${kind === 'ok' ? 'alert-ok' : 'alert-err'}" role="${kind === 'ok' ? 'status' : 'alert'}" ${kind === 'ok' ? raw('data-flash="ok"') : ''}>${icon(kind === 'ok' ? 'check' : 'shield')}<span>${msg}</span></div>`;
}

/** D1 timestamps are UTC "YYYY-MM-DD HH:MM:SS"; render as <time> so client JS can localise. */
export function when(ts: string | null | undefined): SafeHtml {
  if (!ts) return raw('');
  const iso = ts.replace(' ', 'T') + 'Z';
  return html`<time datetime="${iso}">${ts.slice(0, 16)} UTC</time>`;
}

export const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', paid: 'Paid (escrow)', processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered',
  completed: 'Completed', cancelled: 'Cancelled', refunded: 'Refunded', refund_requested: 'Refund requested',
};
export const statusBadge = (s: string) => {
  const cls = s === 'completed' ? 'badge-ok' : s === 'cancelled' || s === 'refunded' ? 'badge-danger' : s === 'shipped' || s === 'delivered' ? 'badge-brand' : 'badge-warn';
  return html`<span class="badge ${cls}">${STATUS_LABEL[s] ?? s}</span>`;
};

export const SHIPPING: Record<string, { label: string; base: number; perUnit: number; eta: string }> = {
  standard: { label: 'Standard shipping', base: 1200, perUnit: 30, eta: '10-15 business days' },
  express: { label: 'Express air', base: 3500, perUnit: 80, eta: '3-5 business days' },
  sea: { label: 'Sea freight', base: 800, perUnit: 10, eta: '30-45 days' },
};
export const shippingCost = (method: string, units: number) => {
  const m = SHIPPING[method];
  return m ? m.base + m.perUnit * units : 0;
};

export function variantText(v: Record<string, string> | string | null | undefined): string {
  let o: Record<string, string> = {};
  if (typeof v === 'string') { try { o = JSON.parse(v) ?? {}; } catch { /* ignore */ } } else if (v) o = v;
  return Object.entries(o).map(([k, val]) => `${k}: ${val}`).join(', ');
}

export const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Australia', 'Germany', 'France', 'Italy', 'Spain', 'Netherlands', 'United Arab Emirates', 'Saudi Arabia', 'Nigeria', 'Kenya', 'South Africa', 'Egypt', 'India', 'China', 'Japan', 'South Korea', 'Singapore', 'Brazil', 'Mexico', 'Other'];
