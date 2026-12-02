// B3: main (super) admin console views.
import { html, raw, SafeHtml } from '../../lib/html';
import { usd } from '../../types';
import { csrfInput, pager, auditTable, type AuditRow } from './index';

const sel = (b: boolean) => (b ? raw(' selected') : '');
const pill = (s: string) => html`<span class="pill ${s}">${s}</span>`;
const act = (action: string, csrf: string, label: string, cls = '', extra: SafeHtml | '' = '') =>
  html`<form method="post" action="${action}">${csrfInput(csrf)}${extra}<button class="${cls}">${label}</button></form>`;

// ───────── overview ─────────
export interface MainStats { pendingBiz: number; pendingAdmins: number; activeVendors: number; buyers: number; orders: number; gmv: number; suspendedBiz: number; admins: number }
export function overviewView(s: MainStats, audit: AuditRow[]): SafeHtml {
  const kpi = (label: string, val: string | number, href: string, hot = false) =>
    html`<a class="kpi ${hot ? 'hot' : ''}" href="${href}"><span>${label}</span><strong>${val}</strong></a>`;
  return html`<section class="kpis">
    ${kpi('Businesses pending', s.pendingBiz, '/admin/main/businesses?status=pending', s.pendingBiz > 0)}
    ${kpi('Admins pending', s.pendingAdmins, '/admin/main/admins?status=pending', s.pendingAdmins > 0)}
    ${kpi('Active vendors', s.activeVendors, '/admin/main/businesses?status=approved')}
    ${kpi('Suspended businesses', s.suspendedBiz, '/admin/main/businesses?status=suspended')}
    ${kpi('Buyers', s.buyers, '/admin/main/users?role=buyer')}
    ${kpi('Staff admins', s.admins, '/admin/main/admins')}
    ${kpi('Orders', s.orders, '/admin/orders')}
    ${kpi('GMV', usd(s.gmv), '/admin/orders')}
  </section>
  <section><h2>Recent activity</h2>${auditTable(audit)}<p><a href="/admin/main/audit">Full audit log &rarr;</a></p></section>`;
}

// ───────── businesses ─────────
export interface BizRow {
  id: number; slug: string; company_name: string; country: string | null; verified: number; status: string; approval_status: string;
  created_at: string; email: string; username: string; products: number;
}
export type BizTab = 'pending' | 'approved' | 'rejected' | 'suspended' | 'all';
export const BIZ_TABS: BizTab[] = ['pending', 'approved', 'rejected', 'suspended', 'all'];

/** Effective business state shown in the UI: suspended wins over approval status. */
export const bizState = (r: { status: string; approval_status: string }) => (r.status === 'suspended' ? 'suspended' : r.approval_status);

export function businessesView(rows: BizRow[], tab: BizTab, q: string, counts: Record<string, number>, csrf: string, pg: SafeHtml): SafeHtml {
  const tabs = html`<nav class="adm-tabs" aria-label="Business status">${BIZ_TABS.map((t) =>
    html`<a href="/admin/main/businesses?status=${t}${q ? '&q=' + encodeURIComponent(q) : ''}" class="${t === tab ? 'on' : ''}"${t === tab ? raw(' aria-current="page"') : ''}>${t[0].toUpperCase() + t.slice(1)} <span class="count">${counts[t] ?? 0}</span></a>`)}</nav>`;
  return html`${tabs}
  <form method="get" class="adm-filter" role="search"><input type="hidden" name="status" value="${tab}">
    <input name="q" value="${q}" placeholder="Search company, slug, email, username" aria-label="Search businesses"><button>Search</button></form>
  ${rows.length ? html`<div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Business</th><th>Owner</th><th>Country</th><th>Products</th><th>State</th><th>Created</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((v) => html`<tr>
    <td data-label="Business"><a href="/admin/main/businesses/${v.id}"><strong>${v.company_name}</strong></a><br><small>/${v.slug}</small></td>
    <td data-label="Owner">${v.email}<br><small>@${v.username}</small></td><td data-label="Country">${v.country ?? ''}</td><td data-label="Products">${v.products}</td>
    <td data-label="State">${pill(bizState(v))}</td><td data-label="Created">${v.created_at}</td>
    <td class="acts" data-label="Actions">
      ${v.approval_status !== 'approved' ? act(`/admin/main/businesses/${v.id}/approve`, csrf, 'Approve', 'primary') : ''}
      <a class="btn-link" href="/admin/main/businesses/${v.id}">Details</a>
      <details class="adm-inline"><summary>Delete</summary><form method="post" action="/admin/main/businesses/${v.id}/remove">${csrfInput(csrf)}
        <input name="confirm" autocomplete="off" required placeholder="type ${v.slug}" aria-label="Type the store slug to confirm deletion"><button class="danger">Delete forever</button></form></details></td></tr>`)}</tbody></table></div>`
    : html`<p class="adm-empty">No businesses in this view.</p>`}${pg}`;
}

export interface BizDetail extends BizRow {
  owner_phone: string | null; owner_country: string | null; owner_name: string | null; owner_id: number; last_login_at: string | null; signup_ip: string | null;
  orders: number; approval_note: string | null; approved_at: string | null; approver: string | null;
}
export function businessDetailView(v: BizDetail, origin: string, csrf: string): SafeHtml {
  const state = bizState(v);
  const row = (k: string, val: unknown) => html`<div><dt>${k}</dt><dd>${val || html`<span class="muted">-</span>`}</dd></div>`;
  return html`<p><a href="/admin/main/businesses">&larr; All businesses</a></p>
  <section class="adm-card"><div class="adm-card-h"><h2>${v.company_name}</h2>${pill(state)}</div>
    <dl class="adm-dl">
      ${row('Store link', html`<a href="/${v.slug}">${origin}/${v.slug}</a>`)}
      ${row('Owner email', v.email)}${row('Owner username', '@' + v.username)}
      ${row('Phone', v.owner_phone)}${row('Country', v.owner_country || v.country)}
      ${row('Created', v.created_at)}${row('Last login', v.last_login_at)}${row('Signup IP', v.signup_ip)}
      ${row('Products', v.products)}${row('Orders', v.orders)}
      ${row('Approval', v.approval_status + (v.approved_at ? ' on ' + v.approved_at : '') + (v.approver ? ' by ' + v.approver : ''))}
      ${row('Review note', v.approval_note)}
    </dl></section>
  <section class="adm-card"><h2>Actions</h2><div class="adm-actions">
    ${v.approval_status !== 'approved' ? act(`/admin/main/businesses/${v.id}/approve`, csrf, 'Approve business', 'primary') : ''}
    ${v.status === 'suspended' ? act(`/admin/main/businesses/${v.id}/reinstate`, csrf, 'Reinstate') : act(`/admin/main/businesses/${v.id}/suspend`, csrf, 'Suspend', 'danger')}
  </div>
  ${v.approval_status !== 'rejected' ? html`<form method="post" action="/admin/main/businesses/${v.id}/reject" class="adm-stack">${csrfInput(csrf)}
    <label for="rej-note">Reject with a reason (shown to the seller)</label>
    <textarea id="rej-note" name="note" rows="3" maxlength="500" required placeholder="What should the seller fix before resubmitting?"></textarea>
    <button class="danger">Reject business</button></form>` : ''}
  <details class="adm-danger"><summary>Remove business permanently</summary>
    <form method="post" action="/admin/main/businesses/${v.id}/remove" class="adm-stack">${csrfInput(csrf)}
      <p>Deletes the business, its products, orders, quotes and the owner account. This cannot be undone. Type <strong>${v.slug}</strong> to confirm.</p>
      <input name="confirm" autocomplete="off" required placeholder="${v.slug}" aria-label="Type the store slug to confirm">
      <button class="danger">Delete forever</button></form></details></section>`;
}

// ───────── admins ─────────
export interface AdminRow { id: number; email: string; username: string; status: string; is_super: number; created_at: string; last_login_at: string | null }
export function adminsView(rows: AdminRow[], tab: string, csrf: string, me: number): SafeHtml {
  const tabs = ['all', 'pending', 'active', 'suspended', 'rejected'];
  const removeForm = (a: AdminRow) => html`<details class="adm-inline"><summary>Remove</summary><form method="post" action="/admin/main/admins/${a.id}/remove">${csrfInput(csrf)}
    <input name="confirm" autocomplete="off" required placeholder="type ${a.username}" aria-label="Type the username to confirm"><button class="danger">Delete</button></form></details>`;
  return html`<nav class="adm-tabs" aria-label="Admin status">${tabs.map((t) => html`<a href="/admin/main/admins?status=${t}" class="${t === tab ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</a>`)}
    <a class="adm-tabs-cta" href="/admin/main/admins/new">+ Create admin</a></nav>
  ${rows.length ? html`<div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Email</th><th>Username</th><th>Status</th><th>Created</th><th>Last login</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((a) => html`<tr>
    <td data-label="Email">${a.email}</td><td data-label="Username">@${a.username}${a.is_super ? html` <span class="pill super">main</span>` : ''}</td>
    <td data-label="Status">${pill(a.status)}</td><td data-label="Created">${a.created_at}</td><td data-label="Last login">${a.last_login_at ?? 'never'}</td>
    <td class="acts" data-label="Actions">${a.is_super || a.id === me ? html`<span class="muted">${a.id === me ? 'you' : 'protected'}</span>` : html`
      ${a.status === 'pending' || a.status === 'rejected' ? act(`/admin/main/admins/${a.id}/approve`, csrf, 'Approve', 'primary') : ''}
      ${a.status === 'pending' ? act(`/admin/main/admins/${a.id}/reject`, csrf, 'Reject', 'danger') : ''}
      ${a.status === 'active' ? act(`/admin/main/admins/${a.id}/suspend`, csrf, 'Suspend', 'danger') : ''}
      ${a.status === 'suspended' ? act(`/admin/main/admins/${a.id}/reinstate`, csrf, 'Reinstate') : ''}
      ${a.status === 'active' || a.status === 'suspended' ? act(`/admin/main/admins/${a.id}/reset`, csrf, 'Reset password') : ''}
      ${removeForm(a)}`}</td></tr>`)}</tbody></table></div>` : html`<p class="adm-empty">No admins in this view.</p>`}`;
}

export function createAdminView(csrf: string, f: { email?: string; username?: string } = {}): SafeHtml {
  return html`<p><a href="/admin/main/admins">&larr; Admins</a></p>
  <section class="adm-card"><h2>Create admin</h2>
    <p class="muted">A strong temporary password is generated and shown once on the next page. Share it securely; the admin should change it.</p>
    <form method="post" action="/admin/main/admins/new" class="adm-stack">${csrfInput(csrf)}
      <label for="na-email">Email</label><input id="na-email" name="email" type="email" required maxlength="120" value="${f.email ?? ''}" autocomplete="off">
      <label for="na-user">Username</label><input id="na-user" name="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9._-]{3,30}" value="${f.username ?? ''}" autocomplete="off">
      <button class="primary">Create admin</button></form></section>`;
}

/** One-time credentials page: never cached, password only rendered here. */
export function secretView(o: { heading: string; username: string; email: string; password: string }): SafeHtml {
  return html`<section class="adm-card secret"><h2>${o.heading}</h2>
    <div class="alert alert-ok" role="status">This password is shown <strong>once</strong>. It is not stored in readable form and cannot be retrieved later.</div>
    <dl class="adm-dl"><div><dt>Email</dt><dd>${o.email}</dd></div><div><dt>Username</dt><dd>@${o.username}</dd></div>
    <div><dt>Temporary password</dt><dd><code id="tmp-pw" class="pw">${o.password}</code>
      <button type="button" class="primary" id="copy-pw">Copy</button> <span id="copy-st" class="muted" aria-live="polite"></span></dd></div></dl>
    <p><a href="/admin/main/admins">Back to admins</a></p></section>
  <script>(function(){var b=document.getElementById('copy-pw');if(!b)return;b.addEventListener('click',function(){var t=document.getElementById('tmp-pw').textContent;var s=document.getElementById('copy-st');function ok(){s.textContent='Copied'}function fb(){var r=document.createRange();r.selectNode(document.getElementById('tmp-pw'));var sel=getSelection();sel.removeAllRanges();sel.addRange(r);try{document.execCommand('copy');ok()}catch(e){s.textContent='Press Ctrl+C'}}if(navigator.clipboard){navigator.clipboard.writeText(t).then(ok,fb)}else fb()})})();</script>`;
}

// ───────── users ─────────
export interface UserRow { id: number; email: string; username: string; role: string; status: string; created_at: string; last_login_at: string | null; slug: string | null }
export function usersView(rows: UserRow[], role: string, q: string, csrf: string, pg: SafeHtml): SafeHtml {
  const roles = ['all', 'buyer', 'vendor'];
  return html`<nav class="adm-tabs" aria-label="Role">${roles.map((r) => html`<a href="/admin/main/users?role=${r}" class="${r === role ? 'on' : ''}">${r === 'all' ? 'All' : r === 'buyer' ? 'Buyers' : 'Vendors'}</a>`)}</nav>
  <form method="get" class="adm-filter" role="search"><input type="hidden" name="role" value="${role}">
    <input name="q" value="${q}" placeholder="Search email or username" aria-label="Search users"><button>Search</button></form>
  ${rows.length ? html`<div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Email</th><th>Username</th><th>Role</th><th>Status</th><th>Created</th><th>Last login</th><th>Actions</th></tr></thead><tbody>
  ${rows.map((u) => html`<tr><td data-label="Email">${u.email}</td><td data-label="Username">@${u.username}</td><td data-label="Role">${u.role}</td>
    <td data-label="Status">${pill(u.status)}</td><td data-label="Created">${u.created_at}</td><td data-label="Last login">${u.last_login_at ?? 'never'}</td>
    <td class="acts" data-label="Actions">
      ${u.status === 'suspended' ? act(`/admin/main/users/${u.id}/reinstate`, csrf, 'Reinstate') : act(`/admin/main/users/${u.id}/suspend`, csrf, 'Suspend', 'danger')}
      ${u.role === 'vendor' && u.slug ? html`<a class="btn-link" href="/admin/main/businesses?q=${u.slug}&status=all">Business</a>` : html`<details class="adm-inline"><summary>Remove</summary><form method="post" action="/admin/main/users/${u.id}/remove">${csrfInput(csrf)}
        <input name="confirm" autocomplete="off" required placeholder="type ${u.username}" aria-label="Type the username to confirm"><button class="danger">Delete</button></form></details>`}
    </td></tr>`)}</tbody></table></div>` : html`<p class="adm-empty">No users found.</p>`}${pg}`;
}

// ───────── demo logins (main admin only) ─────────
export interface DemoAccount { email: string; username: string; role: string; slug: string | null; company: string | null }
/** Shows the shared password of the DEMO accounts only (supplied via Worker secrets). Real users' passwords are never readable. */
export function credentialsView(rows: DemoAccount[], demoPw: string | undefined, adminPw: string | undefined, origin: string): SafeHtml {
  const pw = (p: string | undefined) => (p ? html`<code class="adm-pw">${p}</code>` : html`<em>not configured (set the Worker secret)</em>`);
  return html`<section class="adm-note"><p><strong>Demo accounts only.</strong> These are the sample logins created by the seed script. Real businesses and buyers choose their own passwords, which are stored as one-way hashes and can never be displayed. Delete the demo businesses from the Businesses page before real launch.</p></section>
  <section><h2>Shared demo passwords</h2>
    <table class="adm-table"><tbody>
      <tr><th>Demo buyers and vendors (<code>@demo.test</code>)</th><td>${pw(demoPw)}</td></tr>
      <tr><th>Demo staff admin (<code>admin@bluxury.test</code>)</th><td>${pw(adminPw)}</td></tr>
      <tr><th>Main admin</th><td>Username <code>78938284668</code> (password set by you; stored only as a hash)</td></tr>
    </tbody></table></section>
  <section><h2>Demo accounts</h2>
    <div class="adm-scroll"><table class="adm-table cards"><thead><tr><th>Email</th><th>Username</th><th>Role</th><th>Store</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><td data-label="Email">${r.email}</td><td data-label="Username">${r.username}</td><td data-label="Role">${r.role}</td>
      <td data-label="Store">${r.slug ? html`<a href="${origin}/${r.slug}">/${r.slug}</a>${r.company ? html`<br><small>${r.company}</small>` : ''}` : ''}</td></tr>`)}</tbody></table></div></section>`;
}

export { pager, sel };
