import { purgeUnused } from '../lib/mediaclean';
// B3: main (super) admin console mounted under /admin/main (requireSuper). Mounted by routes/admin.ts.
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { html } from '../lib/html';
import { imageUploader } from '../views/seller/ui';
import { verifyCsrf, requireSuper } from '../lib/session';
import { hashPassword } from '../lib/auth';
import { notify, generatePassword, revokeUserSessions } from '../lib/approval';
import { adminPage, auditTable, pager, type AuditRow } from '../views/admin';
import {
  overviewView, businessesView, businessDetailView, adminsView, createAdminView, secretView, usersView,
  BIZ_TABS, credentialsView, type DemoAccount, type BizRow, type BizDetail, type BizTab, type AdminRow, type UserRow, type MainStats,
} from '../views/admin/main';

const app = new Hono<AppEnv>();
type C = Context<AppEnv>;
const PAGE = 30;

app.use('/admin/main', requireSuper);
app.use('/admin/main/*', requireSuper);

// ───────── helpers ─────────
async function post(c: C): Promise<Record<string, string> | null> {
  if (!(await verifyCsrf(c))) return null;
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (typeof v === 'string') out[k] = v;
  return out;
}
const bad = (c: C) => c.html('<h1>403 - Invalid or missing CSRF token</h1><p><a href="/admin/main">Back</a></p>', 403);
const enc = encodeURIComponent;
const ok = (c: C, to: string, msg: string) => c.redirect(`${to}${to.includes('?') ? '&' : '?'}ok=${enc(msg)}`, 303);
const err = (c: C, to: string, msg: string) => c.redirect(`${to}${to.includes('?') ? '&' : '?'}err=${enc(msg)}`, 303);
const num = (v: string | undefined) => { const n = parseInt(v ?? '', 10); return Number.isFinite(n) ? n : null; };
const pageOf = (c: C) => Math.max(1, num(c.req.query('page')) ?? 1);
const like = (q: string) => `%${q.toLowerCase().replace(/[%_\\]/g, '')}%`;
const page = (c: C, title: string, active: string, body: ReturnType<typeof html>) =>
  c.html(adminPage({ title, active, body, user: c.get('user'), csrf: c.get('csrf'), flash: c.req.query('ok') ?? undefined, error: c.req.query('err') ?? undefined }));

async function audit(c: C, action: string, type: string, id: string | number, detail?: string) {
  const u = c.get('user')!;
  try {
    await c.env.DB.prepare('INSERT INTO audit_log (actor_id, action, target_type, target_id, detail) VALUES (?,?,?,?,?)')
      .bind(u.id, action, type, String(id), detail ?? null).run();
  } catch { /* audit table missing: ignore */ }
}

async function recentAudit(c: C, n: number, offset = 0): Promise<AuditRow[]> {
  try {
    return (await c.env.DB.prepare('SELECT a.id, u.username AS actor, a.action, a.target_type, a.target_id, a.detail, a.created_at FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT ? OFFSET ?')
      .bind(n, offset).all<AuditRow>()).results ?? [];
  } catch { return []; }
}

const one = async (c: C, sql: string, ...b: unknown[]) => (await c.env.DB.prepare(sql).bind(...b).first<{ n: number }>())?.n ?? 0;


// ───────── homepage banner (main app front page) ─────────
export interface HeroCfg { key?: string; headline?: string; sub?: string }
app.get('/admin/main/homepage', async (c) => {
  let cfg: HeroCfg = {};
  try { cfg = JSON.parse((await c.env.KV.get('site:hero')) ?? '{}'); } catch { /* none */ }
  const csrf = c.get('csrf');
  const body = html`<section class="adm-card"><h2>Front-page banner</h2>
    <p class="adm-note">This is the large banner at the top of the B Luxury home page. Each vendor edits their own app's banner in Seller center &rarr; Store.</p>
    <form method="post" action="/admin/main/homepage" class="adm-form">
      <input type="hidden" name="_csrf" value="${csrf}">
      <label>Background image</label>
      ${imageUploader('hero_key', cfg.key ? [cfg.key] : [], { multi: false, label: 'Upload banner image', hint: 'Wide image, around 1600×900. Leave empty for the default emerald design.', csrf })}
      <label for="hh">Headline (optional)</label><input id="hh" class="input" name="headline" maxlength="120" value="${cfg.headline ?? ''}" placeholder="Source the finest from verified manufacturers">
      <label for="hs">Sub-text (optional)</label><textarea id="hs" class="input" name="sub" rows="3" maxlength="300" placeholder="Millions of ready-to-ship and made-to-order products...">${cfg.sub ?? ''}</textarea>
      <div class="row"><button class="btn btn-primary" type="submit">Save banner</button><a class="btn btn-outline" href="/" target="_blank" rel="noopener">View home page</a></div>
    </form></section>`;
  return c.html(adminPage({ title: 'Homepage banner', active: '/admin/main/homepage', body, user: c.get('user'), csrf, flash: c.req.query('ok') ?? undefined, error: c.req.query('err') ?? undefined, uploader: true }));
});
app.post('/admin/main/homepage', async (c) => {
  const f = await post(c); if (!f) return bad(c);
  const key = /^admin\/\d+\/[0-9a-f-]{36}\.(jpg|png|webp|gif)$/.test(f.hero_key ?? '') ? f.hero_key : '';
  const cfg: HeroCfg = { key: key || undefined, headline: (f.headline ?? '').trim().slice(0, 120) || undefined, sub: (f.sub ?? '').trim().slice(0, 300) || undefined };
  let oldKey: string | undefined;
  try { oldKey = (JSON.parse((await c.env.KV.get('site:hero')) ?? '{}') as HeroCfg).key; } catch { /* none */ }
  await c.env.KV.put('site:hero', JSON.stringify(cfg));
  if (oldKey && oldKey !== cfg.key) { const p = purgeUnused(c.env, [oldKey]); try { c.executionCtx.waitUntil(p); } catch { await p; } }
  await audit(c, 'homepage.banner', 'site', 'hero', key || 'default');
  return ok(c, '/admin/main/homepage', 'Front-page banner saved.');
});

// ───────── overview ─────────
app.get('/admin/main', async (c) => {
  const s: MainStats = {
    pendingBiz: await one(c, "SELECT COUNT(*) n FROM vendors WHERE approval_status='pending'"),
    pendingAdmins: await one(c, "SELECT COUNT(*) n FROM users WHERE role='admin' AND status='pending'"),
    activeVendors: await one(c, "SELECT COUNT(*) n FROM vendors WHERE approval_status='approved' AND status='active'"),
    suspendedBiz: await one(c, "SELECT COUNT(*) n FROM vendors WHERE status='suspended'"),
    buyers: await one(c, "SELECT COUNT(*) n FROM users WHERE role='buyer'"),
    admins: await one(c, "SELECT COUNT(*) n FROM users WHERE role='admin'"),
    orders: await one(c, 'SELECT COUNT(*) n FROM orders'),
    gmv: await one(c, "SELECT COALESCE(SUM(total),0) n FROM orders WHERE status NOT IN ('cancelled','refunded')"),
  };
  return page(c, 'Overview', '/admin/main', overviewView(s, await recentAudit(c, 8)));
});

// ───────── businesses ─────────
const TAB_SQL: Record<BizTab, string> = {
  pending: "v.approval_status='pending'",
  approved: "v.approval_status='approved' AND v.status='active'",
  rejected: "v.approval_status='rejected'",
  suspended: "v.status='suspended'",
  all: '1=1',
};

app.get('/admin/main/businesses', async (c) => {
  const tabQ = c.req.query('status') as BizTab;
  const tab: BizTab = BIZ_TABS.includes(tabQ) ? tabQ : 'pending';
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const pg = pageOf(c);
  const where = [TAB_SQL[tab]], b: unknown[] = [];
  if (q) { where.push('(LOWER(v.company_name) LIKE ? OR v.slug LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.username) LIKE ?)'); const l = like(q); b.push(l, l, l, l); }
  const rows = (await c.env.DB.prepare(`SELECT v.id, v.slug, v.company_name, v.country, v.verified, v.status, v.approval_status, v.created_at, u.email, u.username,
      (SELECT COUNT(*) FROM products p WHERE p.vendor_id=v.id) AS products FROM vendors v JOIN users u ON u.id=v.user_id
      WHERE ${where.join(' AND ')} ORDER BY v.id DESC LIMIT ? OFFSET ?`).bind(...b, PAGE + 1, (pg - 1) * PAGE).all<BizRow>()).results ?? [];
  const counts: Record<string, number> = {};
  for (const t of BIZ_TABS) counts[t] = await one(c, `SELECT COUNT(*) n FROM vendors v WHERE ${TAB_SQL[t]}`);
  const base = `/admin/main/businesses?status=${tab}${q ? '&q=' + enc(q) : ''}`;
  return page(c, 'Businesses', '/admin/main/businesses', businessesView(rows.slice(0, PAGE), tab, q, counts, c.get('csrf'), pager(base, pg, rows.length > PAGE)));
});

async function loadBiz(c: C, id: number) {
  return c.env.DB.prepare(`SELECT v.id, v.slug, v.company_name, v.country, v.verified, v.status, v.approval_status, v.approval_note, v.approved_at, v.created_at,
      u.id AS owner_id, u.email, u.username, u.phone AS owner_phone, u.country AS owner_country, u.full_name AS owner_name, u.last_login_at, u.signup_ip,
      a.username AS approver,
      (SELECT COUNT(*) FROM products p WHERE p.vendor_id=v.id) AS products,
      (SELECT COUNT(*) FROM orders o WHERE o.vendor_id=v.id) AS orders
      FROM vendors v JOIN users u ON u.id=v.user_id LEFT JOIN users a ON a.id=v.approved_by WHERE v.id=?`).bind(id).first<BizDetail>();
}

app.get('/admin/main/businesses/:id', async (c) => {
  const id = num(c.req.param('id'));
  const v = id ? await loadBiz(c, id) : null;
  if (!v) return c.notFound();
  return page(c, v.company_name, '/admin/main/businesses', businessDetailView(v, new URL(c.req.url).origin, c.get('csrf')));
});

const bizBack = (id: number) => `/admin/main/businesses/${id}`;

app.post('/admin/main/businesses/:id/:action', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const id = num(c.req.param('id'));
  const action = c.req.param('action');
  const v = id ? await loadBiz(c, id) : null;
  if (!id || !v) return c.notFound();
  const me = c.get('user')!;
  const db = c.env.DB;
  const listBack = `/admin/main/businesses?status=${v.approval_status === 'pending' ? 'pending' : 'all'}`;
  switch (action) {
    case 'approve': {
      await db.prepare("UPDATE vendors SET approval_status='approved', approval_note=NULL, approved_at=datetime('now'), approved_by=? WHERE id=?").bind(me.id, id).run();
      await audit(c, 'business.approve', 'vendor', id, v.company_name);
      await notify(db, v.owner_id, 'business.approved', `Your business ${v.company_name} was approved. Your store is now live.`, `/${v.slug}`, c.env);
      return ok(c, v.approval_status === 'pending' ? listBack : bizBack(id), `${v.company_name} approved`);
    }
    case 'reject': {
      const note = (f.note ?? '').trim().slice(0, 500);
      if (!note) return err(c, bizBack(id), 'A reason is required to reject a business');
      await db.prepare("UPDATE vendors SET approval_status='rejected', approval_note=?, approved_at=NULL, approved_by=? WHERE id=?").bind(note, me.id, id).run();
      await audit(c, 'business.reject', 'vendor', id, `${v.company_name}: ${note}`);
      await notify(db, v.owner_id, 'business.rejected', `Your business ${v.company_name} was not approved: ${note}`, '/seller', c.env);
      return ok(c, bizBack(id), `${v.company_name} rejected`);
    }
    case 'suspend': {
      await db.prepare("UPDATE vendors SET status='suspended' WHERE id=?").bind(id).run();
      await audit(c, 'business.suspend', 'vendor', id, v.company_name);
      await notify(db, v.owner_id, 'business.suspended', `Your business ${v.company_name} has been suspended. Contact support for details.`, '/seller', c.env);
      return ok(c, bizBack(id), `${v.company_name} suspended`);
    }
    case 'reinstate': {
      await db.prepare("UPDATE vendors SET status='active' WHERE id=?").bind(id).run();
      await audit(c, 'business.reinstate', 'vendor', id, v.company_name);
      await notify(db, v.owner_id, 'business.reinstated', `Your business ${v.company_name} has been reinstated.`, '/seller', c.env);
      return ok(c, bizBack(id), `${v.company_name} reinstated`);
    }
    case 'remove': {
      if ((f.confirm ?? '').trim().toLowerCase() !== v.slug.toLowerCase()) return err(c, bizBack(id), `Type the slug "${v.slug}" to confirm removal`);
      try {
        await db.batch([
          db.prepare('DELETE FROM reviews WHERE vendor_id=?').bind(id),
          db.prepare('DELETE FROM rfq_quotes WHERE vendor_id=?').bind(id),
          db.prepare('DELETE FROM conversations WHERE vendor_id=?').bind(id),
          db.prepare('DELETE FROM orders WHERE vendor_id=?').bind(id),
          db.prepare('DELETE FROM page_views WHERE vendor_id=?').bind(id),
          db.prepare('DELETE FROM vendors WHERE id=?').bind(id),
          db.prepare('DELETE FROM users WHERE id=? AND role=?').bind(v.owner_id, 'vendor'),
        ]);
      } catch (e) {
        return err(c, bizBack(id), 'Could not remove: ' + (e instanceof Error ? e.message : 'database error').slice(0, 120));
      }
      try { // best-effort media cleanup
        const list = await c.env.MEDIA.list({ prefix: `vendors/${id}/`, limit: 1000 });
        if (list.objects.length) await c.env.MEDIA.delete(list.objects.map((o) => o.key));
      } catch { /* ignore */ }
      await revokeUserSessions(c.env.KV, v.owner_id).catch(() => {});
      await audit(c, 'business.remove', 'vendor', id, `${v.company_name} (/${v.slug})`);
      return ok(c, '/admin/main/businesses?status=all', `${v.company_name} removed`);
    }
  }
  return c.notFound();
});

// ───────── admins ─────────
const ADMIN_TABS = ['all', 'pending', 'active', 'suspended', 'rejected'];

app.get('/admin/main/admins', async (c) => {
  const t = c.req.query('status') ?? 'all';
  const tab = ADMIN_TABS.includes(t) ? t : 'all';
  const rows = (await c.env.DB.prepare(`SELECT id, email, username, COALESCE(status,'active') AS status, is_super, created_at, last_login_at FROM users
      WHERE role='admin' ${tab !== 'all' ? "AND COALESCE(status,'active')=?" : ''} ORDER BY is_super DESC, id DESC LIMIT 200`)
    .bind(...(tab !== 'all' ? [tab] : [])).all<AdminRow>()).results ?? [];
  return page(c, 'Admins', '/admin/main/admins', adminsView(rows, tab, c.get('csrf'), c.get('user')!.id));
});

const noStore = (c: C) => { c.header('Cache-Control', 'no-store, private'); c.header('Pragma', 'no-cache'); };

app.get('/admin/main/admins/new', (c) => page(c, 'Create admin', '/admin/main/admins', createAdminView(c.get('csrf'))));

app.post('/admin/main/admins/new', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const email = (f.email ?? '').trim().toLowerCase().slice(0, 120);
  const username = (f.username ?? '').trim().toLowerCase().slice(0, 30);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err(c, '/admin/main/admins/new', 'Enter a valid email');
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return err(c, '/admin/main/admins/new', 'Username must be 3-30 characters: letters, numbers, dot, dash or underscore');
  const dup = await c.env.DB.prepare('SELECT 1 FROM users WHERE lower(email)=? OR lower(username)=?').bind(email, username).first();
  if (dup) return err(c, '/admin/main/admins/new', 'Email or username already exists');
  const password = generatePassword(16);
  const { hash, salt } = await hashPassword(password);
  const me = c.get('user')!;
  const r = await c.env.DB.prepare("INSERT INTO users (email, username, password_hash, salt, role, status, approved_by, approved_at) VALUES (?,?,?,?,'admin','active',?,datetime('now'))")
    .bind(email, username, hash, salt, me.id).run();
  await audit(c, 'admin.create', 'user', r.meta.last_row_id as number, username);
  noStore(c);
  return page(c, 'Admin created', '/admin/main/admins', secretView({ heading: 'Admin created', username, email, password }));
});

async function loadTarget(c: C, roleSql: string) {
  const id = num(c.req.param('id'));
  if (!id) return null;
  return c.env.DB.prepare(`SELECT id, email, username, role, is_super, COALESCE(status,'active') AS status FROM users WHERE id=? AND ${roleSql}`).bind(id)
    .first<{ id: number; email: string; username: string; role: string; is_super: number; status: string }>();
}

app.post('/admin/main/admins/:id/:action', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const t = await loadTarget(c, "role='admin'");
  if (!t) return c.notFound();
  const me = c.get('user')!;
  const back = '/admin/main/admins';
  if (t.is_super || t.id === me.id) return err(c, back, 'The main admin account cannot be changed here');
  const db = c.env.DB;
  const setStatus = async (status: string, action: string, kind: string, msg: string, flash: string) => {
    await db.prepare(`UPDATE users SET status=?, approved_by=?, approved_at=CASE WHEN ?='active' THEN datetime('now') ELSE approved_at END WHERE id=?`).bind(status, me.id, status, t.id).run();
    if (status !== 'active') await revokeUserSessions(c.env.KV, t.id).catch(() => {});
    await audit(c, action, 'user', t.id, t.username);
    await notify(db, t.id, kind, msg, '/admin', c.env);
    return ok(c, back, flash);
  };
  switch (c.req.param('action')) {
    case 'approve': return setStatus('active', 'admin.approve', 'admin.approved', 'Your admin account was approved. You can now sign in.', `${t.username} approved`);
    case 'reject': return setStatus('rejected', 'admin.reject', 'admin.rejected', 'Your admin request was not approved.', `${t.username} rejected`);
    case 'suspend': return setStatus('suspended', 'admin.suspend', 'admin.suspended', 'Your admin account has been suspended.', `${t.username} suspended`);
    case 'reinstate': return setStatus('active', 'admin.reinstate', 'admin.reinstated', 'Your admin account has been reinstated.', `${t.username} reinstated`);
    case 'reset': {
      const password = generatePassword(16);
      const { hash, salt } = await hashPassword(password);
      await db.prepare('UPDATE users SET password_hash=?, salt=? WHERE id=?').bind(hash, salt, t.id).run();
      await revokeUserSessions(c.env.KV, t.id).catch(() => {});
      await audit(c, 'admin.reset_password', 'user', t.id, t.username);
      await notify(db, t.id, 'admin.password_reset', 'Your password was reset by the main admin. Sign in with the temporary password you were given.', '/login', c.env);
      noStore(c);
      return page(c, 'Password reset', '/admin/main/admins', secretView({ heading: 'Temporary password generated', username: t.username, email: t.email, password }));
    }
    case 'remove': {
      if ((f.confirm ?? '').trim().toLowerCase() !== t.username.toLowerCase()) return err(c, back, `Type the username "${t.username}" to confirm removal`);
      try { await db.prepare("DELETE FROM users WHERE id=? AND role='admin' AND is_super=0").bind(t.id).run(); }
      catch { return err(c, back, 'Could not remove this admin (it is referenced by other records). Suspend it instead.'); }
      await revokeUserSessions(c.env.KV, t.id).catch(() => {});
      await audit(c, 'admin.remove', 'user', t.id, t.username);
      return ok(c, back, `${t.username} removed`);
    }
  }
  return c.notFound();
});

// ───────── users (buyers / vendors) ─────────
app.get('/admin/main/users', async (c) => {
  const r = c.req.query('role') ?? 'all';
  const role = r === 'buyer' || r === 'vendor' ? r : 'all';
  const q = (c.req.query('q') ?? '').trim().slice(0, 80);
  const pg = pageOf(c);
  const where = ["u.role IN ('buyer','vendor')"], b: unknown[] = [];
  if (role !== 'all') { where.push('u.role=?'); b.push(role); }
  if (q) { where.push('(LOWER(u.email) LIKE ? OR LOWER(u.username) LIKE ?)'); const l = like(q); b.push(l, l); }
  const rows = (await c.env.DB.prepare(`SELECT u.id, u.email, u.username, u.role, COALESCE(u.status,'active') AS status, u.created_at, u.last_login_at, v.slug
      FROM users u LEFT JOIN vendors v ON v.user_id=u.id WHERE ${where.join(' AND ')} ORDER BY u.id DESC LIMIT ? OFFSET ?`)
    .bind(...b, PAGE + 1, (pg - 1) * PAGE).all<UserRow>()).results ?? [];
  const base = `/admin/main/users?role=${role}${q ? '&q=' + enc(q) : ''}`;
  return page(c, 'Users', '/admin/main/users', usersView(rows.slice(0, PAGE), role, q, c.get('csrf'), pager(base, pg, rows.length > PAGE)));
});

app.post('/admin/main/users/:id/:action', async (c) => {
  const f = await post(c);
  if (!f) return bad(c);
  const t = await loadTarget(c, "role IN ('buyer','vendor')");
  if (!t) return c.notFound();
  const db = c.env.DB, back = '/admin/main/users';
  switch (c.req.param('action')) {
    case 'suspend': case 'reinstate': {
      const susp = c.req.param('action') === 'suspend';
      await db.prepare('UPDATE users SET status=? WHERE id=?').bind(susp ? 'suspended' : 'active', t.id).run();
      if (susp) await revokeUserSessions(c.env.KV, t.id).catch(() => {});
      await audit(c, susp ? 'user.suspend' : 'user.reinstate', 'user', t.id, t.username);
      await notify(db, t.id, susp ? 'user.suspended' : 'user.reinstated', susp ? 'Your account has been suspended.' : 'Your account has been reinstated.', '/account', c.env);
      return ok(c, back, `${t.username} ${susp ? 'suspended' : 'reinstated'}`);
    }
    case 'remove': {
      if (t.role !== 'buyer') return err(c, back, 'Remove vendor accounts from the Businesses page');
      if ((f.confirm ?? '').trim().toLowerCase() !== t.username.toLowerCase()) return err(c, back, `Type the username "${t.username}" to confirm removal`);
      try {
        await db.batch([
          db.prepare('DELETE FROM reviews WHERE user_id=?').bind(t.id),
          db.prepare('DELETE FROM messages WHERE sender_id=?').bind(t.id),
          db.prepare('DELETE FROM conversations WHERE buyer_id=?').bind(t.id),
          db.prepare('DELETE FROM orders WHERE buyer_id=?').bind(t.id),
          db.prepare('DELETE FROM rfqs WHERE buyer_id=?').bind(t.id),
          db.prepare("DELETE FROM users WHERE id=? AND role='buyer'").bind(t.id),
        ]);
      } catch (e) {
        return err(c, back, 'Could not remove: ' + (e instanceof Error ? e.message : 'database error').slice(0, 120));
      }
      await audit(c, 'user.remove', 'user', t.id, t.username);
      return ok(c, back, `${t.username} removed`);
    }
  }
  return c.notFound();
});

// ───────── audit log ─────────
app.get('/admin/main/audit', async (c) => {
  const pg = pageOf(c);
  const rows = await recentAudit(c, PAGE + 1, (pg - 1) * PAGE);
  return page(c, 'Audit log', '/admin/main/audit', html`${auditTable(rows.slice(0, PAGE))}${pager('/admin/main/audit', pg, rows.length > PAGE)}`);
});

// ───────── demo logins ─────────
app.get('/admin/main/credentials', async (c) => {
  const rows = (await c.env.DB.prepare(`SELECT u.email, u.username, u.role, v.slug, v.company_name AS company
      FROM users u LEFT JOIN vendors v ON v.user_id=u.id
      WHERE u.email LIKE '%@demo.test' OR u.email='admin@bluxury.test' ORDER BY u.role, u.id`).all<DemoAccount>()).results ?? [];
  await audit(c, 'credentials.view', 'page', 'demo');
  c.header('Cache-Control', 'no-store');
  return page(c, 'Demo logins', '/admin/main/credentials', credentialsView(rows, c.env.DEMO_PASSWORD, c.env.DEMO_ADMIN_PASSWORD, new URL(c.req.url).origin));
});

export default app;
