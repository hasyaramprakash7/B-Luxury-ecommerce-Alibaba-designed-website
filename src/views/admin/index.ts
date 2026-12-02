// A5/B3. Admin page renderers (server-rendered, auto-escaped via html``).
import { html, raw, SafeHtml } from '../../lib/html';
import { layout } from '../layout';
import { usd } from '../../types';
import type { SessionUser } from '../../types';

interface NavItem { href: string; label: string; super?: boolean }
const NAV: NavItem[] = [
  { href: '/admin/main', label: 'Overview', super: true },
  { href: '/admin/main/businesses', label: 'Businesses', super: true },
  { href: '/admin/main/admins', label: 'Admins', super: true },
  { href: '/admin/main/users', label: 'Users', super: true },
  { href: '/admin/main/homepage', label: 'Homepage', super: true },
  { href: '/admin', label: 'Dashboard' },
  { href: '/admin/vendors', label: 'Vendors' },
  { href: '/admin/products', label: 'Products' },
  { href: '/admin/orders', label: 'Orders' },
  { href: '/admin/categories', label: 'Categories' },
  { href: '/admin/audit', label: 'Audit log' },
];

/** Maps a path to the layout() sidebar key (B1 chrome). */
function chromeKey(active: string): string {
  const m: Record<string, string> = {
    '/admin/main': 'main', '/admin/main/businesses': 'businesses', '/admin/main/admins': 'admins', '/admin/main/users': 'users', '/admin/main/homepage': 'homepage',
    '/admin': 'dashboard', '/admin/vendors': 'vendors', '/admin/products': 'products', '/admin/orders': 'orders',
    '/admin/categories': 'categories', '/admin/audit': 'audit', '/admin/main/audit': 'audit',
  };
  return m[active] ?? 'dashboard';
}

export function adminPage(o: { title: string; active: string; body: SafeHtml; user: SessionUser | null; csrf: string; flash?: string; error?: string; uploader?: boolean }): string {
  const isSuper = !!o.user?.is_super;
  const items = NAV.filter((n) => !n.super || isSuper);
  const nav = html`<nav class="adm-nav" aria-label="Admin">${items.map((n) =>
    html`<a href="${n.href}" class="${n.href === o.active ? 'on' : ''}"${n.href === o.active ? raw(' aria-current="page"') : ''}>${n.label}</a>`)}</nav>`;
  const msg = o.error || o.flash;
  const toast = msg
    ? html`<div class="adm-toast ${o.error ? 'err' : ''}" role="${o.error ? 'alert' : 'status'}"><span>${msg}</span><button type="button" class="adm-toast-x" aria-label="Dismiss" onclick="this.parentNode.remove()">&times;</button></div>
      <script>setTimeout(function(){var t=document.querySelector('.adm-toast');if(t)t.classList.add('out')},6000);try{var u=new URL(location.href);u.searchParams.delete('ok');u.searchParams.delete('err');history.replaceState(null,'',u)}catch(e){}</script>`
    : '';
  const body = html`<div class="adm">
    <h1>${isSuper ? 'Main admin' : 'Admin'}: ${o.title}</h1>${nav}
    ${toast}
    ${o.body}</div>`;
  const opts = {
    title: `${o.title} - Admin`, body, user: o.user, csrf: o.csrf, chrome: 'seller' as const, app: 'admin', active: chromeKey(o.active),
    head: raw('<link rel="stylesheet" href="/css/admin.css">' + (o.uploader ? '<link rel="stylesheet" href="/css/seller.css">' : '') + '<meta name="robots" content="noindex">'),
    scripts: o.uploader ? ['/js/seller.js'] : undefined,
  };
  return layout(opts as Parameters<typeof layout>[0]);
}

export const csrfInput = (csrf: string) => html`<input type="hidden" name="_csrf" value="${csrf}">`;

export function pager(base: string, page: number, hasMore: boolean): SafeHtml {
  const sep = base.includes('?') ? '&' : '?';
  return html`<p class="adm-pager">${page > 1 ? html`<a href="${base}${sep}page=${page - 1}">&larr; Prev</a>` : ''}
    <span>Page ${page}</span>${hasMore ? html`<a href="${base}${sep}page=${page + 1}">Next &rarr;</a>` : ''}</p>`;
}

export function dashboardView(s: Record<string, number>, byStatus: { status: string; n: number }[], audit: AuditRow[], _csrf: string, isSuper = false): SafeHtml {
  const kpi = (label: string, val: string | number, href?: string) =>
    html`<div class="kpi">${href ? html`<a href="${href}">${label}</a>` : label}<strong>${val}</strong></div>`;
  return html`<section class="kpis">
    ${kpi('Users', s.users, isSuper ? '/admin/main/users' : undefined)}${kpi('Vendors', s.vendors, '/admin/vendors')}
    ${kpi('Awaiting verification', s.unverified, '/admin/vendors?verified=0')}${kpi('Suspended', s.suspended, '/admin/vendors?status=suspended')}
    ${kpi('Active products', s.products, '/admin/products')}${kpi('Orders', s.orders, '/admin/orders')}
    ${kpi('Orders (7d)', s.orders7)}${kpi('GMV (non-cancelled)', usd(s.gmv))}
    ${kpi('Open RFQs', s.rfqs)}${kpi('Page views (30d)', s.views30)}
  </section>
  <section><h2>Orders by status</h2><div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Status</th><th>Count</th></tr></thead><tbody>
    ${byStatus.map((r) => html`<tr><td data-label="Status">${r.status}</td><td data-label="Count">${r.n}</td></tr>`)}</tbody></table></div></section>
  <section><h2>Recent admin activity</h2>${auditTable(audit)}</section>`;
}

export interface AuditRow { id: number; actor: string | null; action: string; target_type: string | null; target_id: string | null; detail: string | null; created_at: string }
export function auditTable(rows: AuditRow[]): SafeHtml {
  if (!rows.length) return html`<p class="muted">No activity yet.</p>`;
  return html`<div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>When (UTC)</th><th>Admin</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><td data-label="When">${r.created_at}</td><td data-label="Admin">${r.actor ?? '-'}</td><td data-label="Action">${r.action}</td><td data-label="Target">${r.target_type ?? ''} ${r.target_id ?? ''}</td><td data-label="Detail">${r.detail ?? ''}</td></tr>`)}</tbody></table></div>`;
}

export interface VendorRow { id: number; slug: string; company_name: string; country: string | null; verified: number; status: string; approval_status: string; email: string; products: number; created_at: string }
export function vendorsView(rows: VendorRow[], q: string, filters: { verified: string; status: string }, csrf: string, pg: SafeHtml, isSuper = false): SafeHtml {
  return html`<form method="get" class="adm-filter" role="search">
    <input name="q" value="${q}" placeholder="Search company, slug, email" aria-label="Search vendors">
    <select name="verified" aria-label="Verified filter"><option value="">Any verification</option><option value="1"${filters.verified === '1' ? raw(' selected') : ''}>Verified</option><option value="0"${filters.verified === '0' ? raw(' selected') : ''}>Unverified</option></select>
    <select name="status" aria-label="Status filter"><option value="">Any status</option><option value="active"${filters.status === 'active' ? raw(' selected') : ''}>Active</option><option value="suspended"${filters.status === 'suspended' ? raw(' selected') : ''}>Suspended</option></select>
    <button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Vendor</th><th>Email</th><th>Country</th><th>Products</th><th>Approval</th><th>Verified</th><th>Status</th>${isSuper ? html`<th>Actions</th>` : ''}</tr></thead><tbody>
  ${rows.map((v) => html`<tr>
    <td data-label="Vendor"><a href="/${v.slug}">${v.company_name}</a><br><small>/${v.slug}</small></td><td data-label="Email">${v.email}</td><td data-label="Country">${v.country ?? ''}</td><td data-label="Products">${v.products}</td>
    <td data-label="Approval"><span class="pill ${v.approval_status}">${v.approval_status}</span></td>
    <td data-label="Verified">${v.verified ? 'Yes' : 'No'}</td><td data-label="Status"><span class="pill ${v.status}">${v.status}</span></td>
    ${isSuper ? html`<td class="acts" data-label="Actions">
      <form method="post" action="/admin/vendors/${v.id}/verify">${csrfInput(csrf)}<button>${v.verified ? 'Remove badge' : 'Verify'}</button></form>
      <a class="btn-link" href="/admin/main/businesses/${v.id}">Review</a>
    </td>` : ''}</tr>`)}</tbody></table></div>${pg}`;
}

export interface ProductRow { id: number; title: string; status: string; base_price: number; company_name: string; slug: string; category: string | null; sold_count: number }
export function productsView(rows: ProductRow[], q: string, status: string, csrf: string, pg: SafeHtml): SafeHtml {
  return html`<form method="get" class="adm-filter" role="search">
    <input name="q" value="${q}" placeholder="Search title" aria-label="Search products">
    <select name="status" aria-label="Status filter"><option value="">Any status</option>${['active', 'draft', 'archived'].map((s) => html`<option value="${s}"${s === status ? raw(' selected') : ''}>${s}</option>`)}</select>
    <button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Product</th><th>Vendor</th><th>Category</th><th>Price</th><th>Sold</th><th>Status</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((p) => html`<tr><td data-label="Product"><a href="/p/${p.id}">${p.title}</a></td><td data-label="Vendor">${p.company_name}</td><td data-label="Category">${p.category ?? ''}</td><td data-label="Price">${usd(p.base_price)}</td><td data-label="Sold">${p.sold_count}</td>
    <td data-label="Status"><span class="pill ${p.status}">${p.status}</span></td>
    <td class="acts" data-label="Actions"><form method="post" action="/admin/products/${p.id}/${p.status === 'archived' ? 'restore' : 'archive'}">${csrfInput(csrf)}
      <button class="${p.status === 'archived' ? '' : 'danger'}">${p.status === 'archived' ? 'Restore' : 'Archive'}</button></form></td></tr>`)}</tbody></table></div>${pg}`;
}

export interface OrderRow { id: number; status: string; payment_status: string; total: number; created_at: string; buyer: string; company_name: string }
export function ordersView(rows: OrderRow[], status: string, pg: SafeHtml): SafeHtml {
  const sts = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded'];
  return html`<form method="get" class="adm-filter"><select name="status" aria-label="Status filter"><option value="">Any status</option>
    ${sts.map((s) => html`<option value="${s}"${s === status ? raw(' selected') : ''}>${s}</option>`)}</select><button>Filter</button></form>
  <div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>#</th><th>Date</th><th>Buyer</th><th>Vendor</th><th>Total</th><th>Status</th><th>Payment</th></tr></thead><tbody>
  ${rows.map((o) => html`<tr><td data-label="#">${o.id}</td><td data-label="Date">${o.created_at}</td><td data-label="Buyer">${o.buyer}</td><td data-label="Vendor">${o.company_name}</td><td data-label="Total">${usd(o.total)}</td>
    <td data-label="Status"><span class="pill ${o.status}">${o.status}</span></td><td data-label="Payment">${o.payment_status}</td></tr>`)}</tbody></table></div>${pg}`;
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
