// A5 owns. Admin page renderers (server-rendered, auto-escaped via html``).
import { html, raw, SafeHtml } from '../../lib/html';
import { layout } from '../layout';
import { usd } from '../../types';
import type { SessionUser } from '../../types';

const NAV: [string, string][] = [
  ['/admin', 'Dashboard'], ['/admin/vendors', 'Vendors'], ['/admin/products', 'Products'],
  ['/admin/orders', 'Orders'], ['/admin/categories', 'Categories'], ['/admin/audit', 'Audit log'],
];

export function adminPage(o: { title: string; active: string; body: SafeHtml; user: SessionUser | null; csrf: string; flash?: string }): string {
  const nav = html`<nav class="adm-nav" aria-label="Admin">${NAV.map(([href, label]) =>
    html`<a href="${href}" class="${href === o.active ? 'on' : ''}"${href === o.active ? raw(' aria-current="page"') : ''}>${label}</a>`)}</nav>`;
  const body = html`<div class="adm">
    <h1>Admin: ${o.title}</h1>${nav}
    ${o.flash ? html`<p class="adm-flash" role="status">${o.flash}</p>` : ''}
    ${o.body}</div>`;
  return layout({
    title: `${o.title} - Admin`, body, user: o.user, csrf: o.csrf, chrome: 'seller',
    head: raw('<link rel="stylesheet" href="/css/admin.css"><meta name="robots" content="noindex">'),
  });
}

export const csrfInput = (csrf: string) => html`<input type="hidden" name="_csrf" value="${csrf}">`;

export function pager(base: string, page: number, hasMore: boolean): SafeHtml {
  const sep = base.includes('?') ? '&' : '?';
  return html`<p class="adm-pager">${page > 1 ? html`<a href="${base}${sep}page=${page - 1}">&larr; Prev</a>` : ''}
    <span>Page ${page}</span>${hasMore ? html`<a href="${base}${sep}page=${page + 1}">Next &rarr;</a>` : ''}</p>`;
}

export function dashboardView(s: Record<string, number>, byStatus: { status: string; n: number }[], audit: AuditRow[], csrf: string): SafeHtml {
  const kpi = (label: string, val: string | number, href?: string) =>
    html`<div class="kpi">${href ? html`<a href="${href}">${label}</a>` : label}<strong>${val}</strong></div>`;
  return html`<section class="kpis">
    ${kpi('Users', s.users, '/admin/vendors')}${kpi('Vendors', s.vendors, '/admin/vendors')}
    ${kpi('Awaiting verification', s.unverified, '/admin/vendors?verified=0')}${kpi('Suspended', s.suspended, '/admin/vendors?status=suspended')}
    ${kpi('Active products', s.products, '/admin/products')}${kpi('Orders', s.orders, '/admin/orders')}
    ${kpi('Orders (7d)', s.orders7)}${kpi('GMV (non-cancelled)', usd(s.gmv))}
    ${kpi('Open RFQs', s.rfqs)}${kpi('Page views (30d)', s.views30)}
  </section>
  <section><h2>Orders by status</h2><table class="adm-table"><thead><tr><th>Status</th><th>Count</th></tr></thead><tbody>
    ${byStatus.map((r) => html`<tr><td>${r.status}</td><td>${r.n}</td></tr>`)}</tbody></table></section>
  <section><h2>Recent admin activity</h2>${auditTable(audit)}</section>`;
}

export interface AuditRow { id: number; actor: string | null; action: string; target_type: string | null; target_id: string | null; detail: string | null; created_at: string }
export function auditTable(rows: AuditRow[]): SafeHtml {
  if (!rows.length) return html`<p class="muted">No activity yet.</p>`;
  return html`<table class="adm-table"><thead><tr><th>When (UTC)</th><th>Admin</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><td>${r.created_at}</td><td>${r.actor ?? '-'}</td><td>${r.action}</td><td>${r.target_type ?? ''} ${r.target_id ?? ''}</td><td>${r.detail ?? ''}</td></tr>`)}</tbody></table>`;
}

export interface VendorRow { id: number; slug: string; company_name: string; country: string | null; verified: number; status: string; email: string; products: number; created_at: string }
export function vendorsView(rows: VendorRow[], q: string, filters: { verified: string; status: string }, csrf: string, pg: SafeHtml): SafeHtml {
  return html`<form method="get" class="adm-filter" role="search">
    <input name="q" value="${q}" placeholder="Search company, slug, email" aria-label="Search vendors">
    <select name="verified" aria-label="Verified filter"><option value="">Any verification</option><option value="1"${filters.verified === '1' ? raw(' selected') : ''}>Verified</option><option value="0"${filters.verified === '0' ? raw(' selected') : ''}>Unverified</option></select>
    <select name="status" aria-label="Status filter"><option value="">Any status</option><option value="active"${filters.status === 'active' ? raw(' selected') : ''}>Active</option><option value="suspended"${filters.status === 'suspended' ? raw(' selected') : ''}>Suspended</option></select>
    <button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table"><thead><tr><th>Vendor</th><th>Email</th><th>Country</th><th>Products</th><th>Verified</th><th>Status</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((v) => html`<tr>
    <td><a href="/${v.slug}">${v.company_name}</a><br><small>/${v.slug}</small></td><td>${v.email}</td><td>${v.country ?? ''}</td><td>${v.products}</td>
    <td>${v.verified ? 'Yes' : 'No'}</td><td><span class="pill ${v.status}">${v.status}</span></td>
    <td class="acts">
      <form method="post" action="/admin/vendors/${v.id}/verify">${csrfInput(csrf)}<button>${v.verified ? 'Remove badge' : 'Verify'}</button></form>
      <form method="post" action="/admin/vendors/${v.id}/suspend">${csrfInput(csrf)}<button class="${v.status === 'active' ? 'danger' : ''}">${v.status === 'active' ? 'Suspend' : 'Unsuspend'}</button></form>
    </td></tr>`)}</tbody></table></div>${pg}`;
}

export interface ProductRow { id: number; title: string; status: string; base_price: number; company_name: string; slug: string; category: string | null; sold_count: number }
export function productsView(rows: ProductRow[], q: string, status: string, csrf: string, pg: SafeHtml): SafeHtml {
  return html`<form method="get" class="adm-filter" role="search">
    <input name="q" value="${q}" placeholder="Search title" aria-label="Search products">
    <select name="status" aria-label="Status filter"><option value="">Any status</option>${['active', 'draft', 'archived'].map((s) => html`<option value="${s}"${s === status ? raw(' selected') : ''}>${s}</option>`)}</select>
    <button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table"><thead><tr><th>Product</th><th>Vendor</th><th>Category</th><th>Price</th><th>Sold</th><th>Status</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((p) => html`<tr><td><a href="/p/${p.id}">${p.title}</a></td><td>${p.company_name}</td><td>${p.category ?? ''}</td><td>${usd(p.base_price)}</td><td>${p.sold_count}</td>
    <td><span class="pill ${p.status}">${p.status}</span></td>
    <td class="acts"><form method="post" action="/admin/products/${p.id}/${p.status === 'archived' ? 'restore' : 'archive'}">${csrfInput(csrf)}
      <button class="${p.status === 'archived' ? '' : 'danger'}">${p.status === 'archived' ? 'Restore' : 'Archive'}</button></form></td></tr>`)}</tbody></table></div>${pg}`;
}

export interface OrderRow { id: number; status: string; payment_status: string; total: number; created_at: string; buyer: string; company_name: string }
export function ordersView(rows: OrderRow[], status: string, pg: SafeHtml): SafeHtml {
  const sts = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded'];
  return html`<form method="get" class="adm-filter"><select name="status" aria-label="Status filter"><option value="">Any status</option>
    ${sts.map((s) => html`<option value="${s}"${s === status ? raw(' selected') : ''}>${s}</option>`)}</select><button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table"><thead><tr><th>#</th><th>Date</th><th>Buyer</th><th>Vendor</th><th>Total</th><th>Status</th><th>Payment</th></tr></thead><tbody>
  ${rows.map((o) => html`<tr><td>${o.id}</td><td>${o.created_at}</td><td>${o.buyer}</td><td>${o.company_name}</td><td>${usd(o.total)}</td>
    <td><span class="pill ${o.status}">${o.status}</span></td><td>${o.payment_status}</td></tr>`)}</tbody></table></div>${pg}`;
}

export interface CatRow { id: number; slug: string; name: string; parent_id: number | null; sort: number; products: number }
export function categoriesView(rows: CatRow[], csrf: string): SafeHtml {
  const kids = (pid: number | null) => rows.filter((r) => r.parent_id === pid).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const node = (c: CatRow): SafeHtml => html`<li>
    <form method="post" action="/admin/categories/${c.id}/update" class="cat-row">${csrfInput(csrf)}
      <input name="name" value="${c.name}" aria-label="Name" required maxlength="80"><input name="sort" type="number" value="${c.sort}" aria-label="Sort" class="num">
      <small>/c/${c.slug} &middot; ${c.products} products</small><button>Save</button></form>
    <form method="post" action="/admin/categories/${c.id}/delete">${csrfInput(csrf)}<button class="danger">Delete</button></form>
    ${kids(c.id).length ? html`<ul>${kids(c.id).map(node)}</ul>` : ''}</li>`;
  return html`<form method="post" action="/admin/categories" class="adm-filter">${csrfInput(csrf)}
    <input name="name" placeholder="New category name" required maxlength="80" aria-label="Name">
    <input name="slug" placeholder="slug (optional)" maxlength="60" aria-label="Slug">
    <select name="parent_id" aria-label="Parent"><option value="">Top level</option>${rows.map((r) => html`<option value="${r.id}">${r.name}</option>`)}</select>
    <button>Add category</button></form>
  <ul class="cat-tree">${kids(null).map(node)}</ul>`;
}
