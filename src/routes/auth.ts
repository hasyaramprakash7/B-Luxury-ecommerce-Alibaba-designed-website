// A1 owns. Login / signup (buyer + seller) / logout + slug availability API.
import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AppEnv, SessionUser } from '../types';
import { html, raw, SafeHtml } from '../lib/html';
import { RESERVED, slugify } from '../lib/reserved';
import { hashPassword, verifyPassword } from '../lib/auth';
import { createSession, destroySession, verifyCsrf } from '../lib/session';
import { notifySupers } from '../lib/approval';
import { layout } from '../views/layout';
import { providers, otherAccount } from './signin';

const app = new Hono<AppEnv>();

const COUNTRIES = ['United States', 'China', 'India', 'Germany', 'United Kingdom', 'France', 'Italy', 'Spain', 'Turkey', 'Vietnam',
  'Thailand', 'Indonesia', 'Japan', 'South Korea', 'Brazil', 'Mexico', 'Canada', 'Australia', 'United Arab Emirates', 'Saudi Arabia',
  'Egypt', 'Nigeria', 'South Africa', 'Pakistan', 'Bangladesh', 'Poland', 'Netherlands', 'Other'];

const MAX_LOGIN_FAILS = 8;
const LOGIN_WINDOW = 15 * 60;

/** Only same-site relative paths. */
function safeNext(n: unknown): string | null {
  if (typeof n !== 'string' || !n.startsWith('/') || n.startsWith('//') || n.startsWith('/\\') || n.length > 300) return null;
  if (/^\/(login|signup|logout)(\/|\?|$)/.test(n)) return null;
  return n;
}

function homeFor(role: SessionUser['role'], next: string | null, isSuper = false): string {
  if (role === 'vendor') return next && /^\/seller(\/|\?|$)/.test(next) ? next : '/seller';
  if (role === 'admin' && next && /^\/admin(\/|\?|$)/.test(next)) return next;
  if (role === 'admin') return isSuper ? '/admin/main' : '/admin';
  return next || '/';
}

const ip = (c: { req: { header: (n: string) => string | undefined } }) =>
  c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'local';

// ───────────────────────── rendering ─────────────────────────
const AI: Record<string, string> = {
  user: '<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="8" r="4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  store: '<path d="M3 9 5 4h14l2 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
};
const aico = (n: string) => raw(`<svg class="fld-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${AI[n] || ''}</svg>`);
const EYE = raw('<button class="fld-eye" type="button" data-pw-toggle aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>');

function field(label: string, name: string, o: { type?: string; value?: string; required?: boolean; autocomplete?: string; hint?: string; extra?: string; min?: number; max?: number; icon?: string; placeholder?: string } = {}): SafeHtml {
  const pw = o.type === 'password';
  return html`<div class="form-row fld">
    <label for="f-${name}">${label}</label>
    <div class="fld-box">
      ${aico(o.icon || (pw ? 'lock' : name === 'email' ? 'mail' : name === 'company' ? 'store' : 'user'))}
      <input id="f-${name}" class="fld-input" name="${name}" type="${o.type || 'text'}" value="${o.value || ''}" ${o.placeholder ? raw(`placeholder="${o.placeholder.replace(/"/g, '')}"`) : ''} ${o.required ? raw('required') : ''}
        ${o.autocomplete ? raw(`autocomplete="${o.autocomplete}"`) : ''} ${o.min ? raw(`minlength="${o.min}"`) : ''} ${o.max ? raw(`maxlength="${o.max}"`) : ''} ${raw(o.extra || '')}>
      ${pw ? EYE : ''}
    </div>
    ${o.hint ? html`<small class="hint">${o.hint}</small>` : ''}
  </div>`;
}

const AUTH_JS = raw(`<script>
document.addEventListener('click',function(e){var b=e.target.closest('[data-pw-toggle]');if(!b)return;var i=b.parentNode.querySelector('input');if(!i)return;var s=i.type==='password';i.type=s?'text':'password';b.setAttribute('aria-pressed',s?'true':'false');b.setAttribute('aria-label',s?'Hide password':'Show password');});
</script>`);

/** Split luxury shell shared by sign in / sign up / admin request. */
function authShell(card: SafeHtml, tagline = 'Wholesale, elevated.'): SafeHtml {
  return html`<main class="auth-split">
  <aside class="auth-art" aria-hidden="true"><div class="auth-art-in">
    <a class="auth-art-logo" href="/"><img src="/img/logo-bluxury.png" alt="" width="64" height="64"><span><b>B</b> Luxury</span></a>
    <h2>${tagline}</h2>
    <p>Verified manufacturers, secure escrow and a storefront of your own, in one refined marketplace.</p>
    <ul><li>Verified suppliers &amp; Trade Assurance</li><li>Your own branded store link and app</li><li>Real-time chat and quotations</li></ul>
  </div></aside>
  <section class="auth-pane"><div class="auth-card">${card}</div></section>
  </main>${AUTH_JS}`;
}

function errorBox(errors: string[]): SafeHtml | '' {
  if (!errors.length) return '';
  return html`<div class="alert alert-error" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>`;
}

const WA_SVG = raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>');
const G_SVG = raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.7H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.2H2.1a11 11 0 0 0 0 9.7L5.7 14z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.2L5.7 10c.9-2.7 3.4-4.6 6.3-4.6z"/></svg>');
const LI_SVG = raw('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect width="24" height="24" rx="4" fill="#0A66C2"/><path fill="#fff" d="M7 9.5h2.6V18H7zM8.3 5.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM11.2 9.5h2.5v1.2c.4-.7 1.2-1.4 2.6-1.4 2.7 0 3.2 1.8 3.2 4.1V18h-2.6v-4c0-1 0-2.2-1.4-2.2s-1.6 1-1.6 2.1V18h-2.6z"/></svg>');
const PK_SVG = raw('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 11v3M8.5 8.6A5 5 0 0 1 17 12v1.5M7 12v2a5 5 0 0 0 1 3M12 4a8 8 0 0 0-8 8v1M20 12a8 8 0 0 0-3-6.2M16 17.5a8 8 0 0 0 1-2.5M12 17v3"/></svg>');

const FACE_SVG = raw('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 16a3.5 3.5 0 0 0 5 0"/></svg>');

/** Websites cannot choose fingerprint or face: the phone uses its own lock. So one button, named after
 *  what this device will actually ask for. */
export function biometric(ua: string): { kind: string; label: string; icon: SafeHtml } {
  if (/iPhone|iPad|iPod/i.test(ua)) return { kind: 'face', label: 'Face ID', icon: FACE_SVG };
  if (/Android/i.test(ua)) return { kind: 'fingerprint', label: 'Fingerprint', icon: PK_SVG };
  if (/Macintosh|Mac OS X/i.test(ua)) return { kind: 'touchid', label: 'Touch ID', icon: PK_SVG };
  if (/Windows/i.test(ua)) return { kind: 'hello', label: 'Windows Hello', icon: FACE_SVG };
  return { kind: 'passkey', label: 'Fingerprint / Face ID', icon: PK_SVG };
}

/** The four one-tap ways in, on both sign-in and sign-up: WhatsApp, Google, Fingerprint, Face ID
 *  (plus LinkedIn when it is set up). Fingerprint and Face ID are both passkeys: the phone uses the lock it has.
 *  On sign-up they create a brand-new account with no email, phone or password. A provider whose keys are not
 *  set yet still shows its button; tapping it says it is coming soon (data-auth-soon). */
function methods(c: any, next: string | null | undefined, mode: 'login' | 'signup'): SafeHtml {
  const on = providers(c.env);
  const nq = next ? '?next=' + encodeURIComponent(next) : '';
  const verb = mode === 'signup' ? 'Sign up' : 'Continue';
  const pk = mode === 'signup' ? 'data-passkey-signup' : 'data-passkey-login';
  const bio = biometric(c.req.header('user-agent') || '');
  return html`<div class="auth-methods" data-auth data-next="${next || ''}" data-mode="${mode}">
      ${on.whatsapp ? html`<button type="button" class="btn btn-lg btn-block auth-m auth-wa" data-wa-start>${WA_SVG}<span>${verb} with WhatsApp</span></button>
      <div class="auth-wa-box" data-wa-box hidden aria-live="polite">
        <p class="small">Send this code from your WhatsApp. It is already typed in for you:</p>
        <p class="auth-wa-code" data-wa-code></p>
        <a class="btn btn-lg btn-block auth-m auth-wa" data-wa-open href="#" target="_blank" rel="noopener">${WA_SVG}<span>Open WhatsApp and send</span></a>
        <p class="small muted" data-wa-status>Waiting for your message...</p>
        <button type="button" class="btn btn-sm" data-wa-cancel>Cancel</button>
      </div>` : html`<button type="button" class="btn btn-lg btn-block auth-m auth-wa" data-auth-soon="WhatsApp">${WA_SVG}<span>${verb} with WhatsApp</span></button>`}
      ${on.google ? html`<a class="btn btn-lg btn-block auth-m auth-google" data-auth-link href="/auth/google${nq}">${G_SVG}<span>${verb} with Google</span></a>`
        : html`<button type="button" class="btn btn-lg btn-block auth-m auth-google" data-auth-soon="Google">${G_SVG}<span>${verb} with Google</span></button>`}
      <button type="button" class="btn btn-lg btn-block auth-m auth-passkey" ${raw(pk)} data-kind="${bio.kind}">${bio.icon}<span>${mode === 'signup' ? 'Sign up with ' : 'Continue with '}${bio.label}</span></button>
      ${on.linkedin ? html`<a class="btn btn-lg btn-block auth-m auth-linkedin" data-auth-link href="/auth/linkedin${nq}">${LI_SVG}<span>${verb} with LinkedIn</span></a>` : ''}
      ${mode === 'signup' ? html`<p class="small muted auth-pk-note">${PK_SVG}<span>${bio.label} uses your phone's own lock: no email, phone number or password needed. Signing up another way? You can turn it on right after.</span></p>` : ''}
      <p class="small muted auth-err" data-auth-err role="alert" hidden></p>
    </div>`;
}

/** Sign-in page: passkey, WhatsApp, Google, LinkedIn, then password (staff / existing accounts). */
function renderLogin(c: any, o: { errors?: string[]; username?: string; next?: string | null; msg?: string; other?: { name: string } | null } = {}): string {
  const nq = o.next ? '?next=' + encodeURIComponent(o.next) : '';
  const body = authShell(html`
    <a class="auth-brand" href="/"><img src="/img/logo-bluxury.png" alt="" width="44" height="44"><span><b>B</b> Luxury</span></a>
    <h1>Welcome</h1>
    <p class="auth-sub">Sign in or create your account in one tap. No password needed.</p>
    ${o.msg ? html`<div class="alert" role="status">${o.msg}</div>` : ''}
    ${errorBox(o.errors || [])}
    ${o.other ? html`<form class="auth-continue" method="post" action="/auth/continue">
      ${o.next ? html`<input type="hidden" name="next" value="${o.next}">` : ''}
      <button class="btn btn-gold btn-lg btn-block" type="submit">Continue as ${o.other.name}</button>
      <p class="small muted">You are signed in to another store's app on this phone. One tap signs you in here too.</p>
    </form>
    <p class="auth-or"><span>or use another way</span></p>` : ''}
    ${methods(c, o.next, 'login')}
    <div class="auth-pw"><p class="auth-or"><span>or sign in with your email / username and password</span></p>
      <form method="post" action="/login" novalidate>
        <input type="hidden" name="_csrf" value="${c.get('csrf')}">
        ${o.next ? html`<input type="hidden" name="next" value="${o.next}">` : ''}
        ${field('Email or username', 'username', { value: o.username, required: true, autocomplete: 'username', max: 120 })}
        ${field('Password', 'password', { type: 'password', required: true, autocomplete: 'current-password', max: 200 })}
        <button class="btn btn-primary btn-lg btn-block auth-btn" type="submit">Sign in</button>
      </form>
    </div>
    <p class="auth-alt">New to B Luxury? <a href="/signup${nq}">Create an account</a>. Selling? <a href="/signup?as=seller">Open a store</a>. Staff? <a href="/admin/register">Request admin access</a>.</p>
    <p class="auth-alt small">By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
  `);
  return layout({ title: 'Sign in', body, user: c.get('user'), csrf: c.get('csrf'), chrome: 'bare' });
}

interface SignupForm { as: 'buyer' | 'seller'; company: string; email: string; username: string; country: string; full_name: string; next: string | null }

function renderSignup(c: any, f: SignupForm, errors: string[] = [], status = 200) {
  const seller = f.as === 'seller';
  // buyers: one-tap buttons first, the email + password form folded underneath (open when nothing else is set up)
  const oneTap = !seller;
  const body = html`${authShell(html`
    <a class="auth-brand" href="/"><img src="/img/logo-bluxury.png" alt="" width="44" height="44"><span><b>B</b> Luxury</span></a>
    <h1>${seller ? 'Open your store' : 'Create your account'}</h1>
    <p class="auth-sub">${seller ? 'Create your business account. Our team reviews every new business before its public storefront goes live; you can set up your profile and products while you wait.' : 'Source products, request quotes and chat with suppliers.'}</p>
    ${errorBox(errors)}
    ${oneTap ? html`${methods(c, f.next, 'signup')}
    <div class="auth-pw"><p class="auth-or"><span>or sign up with username, email and password</span></p>` : ''}
    <form method="post" action="/signup" novalidate id="signup-form">
      <input type="hidden" name="_csrf" value="${c.get('csrf')}">
      <input type="hidden" name="as" value="${f.as}">
      ${f.next ? html`<input type="hidden" name="next" value="${f.next}">` : ''}
      ${seller ? html`
        ${field('Company name', 'company', { value: f.company, required: true, min: 2, max: 80, autocomplete: 'organization', extra: 'data-slug-source' })}
        <div class="form-row store-link-preview" id="store-link" aria-live="polite">
          <small class="hint">Your store link: <strong id="store-link-url">…/your-company</strong> <span id="store-link-state"></span></small>
        </div>` : html`${field('Full name (optional)', 'full_name', { value: f.full_name, max: 80, autocomplete: 'name' })}`}
      ${field('Email', 'email', { type: 'email', value: f.email, required: true, autocomplete: 'email', max: 120 })}
      ${field('Username', 'username', { value: f.username, required: true, min: 3, max: 30, autocomplete: 'username', hint: 'Letters, numbers, dot, dash and underscore (3-30 characters).' })}
      ${field('Password', 'password', { type: 'password', required: true, min: 8, max: 200, autocomplete: 'new-password', hint: 'At least 8 characters.' })}
      <div class="form-row">
        <label for="f-country">Country / region</label>
        <select id="f-country" name="country">
          <option value="">Select…</option>
          ${COUNTRIES.map((n) => html`<option value="${n}" ${n === f.country ? raw('selected') : ''}>${n}</option>`)}
        </select>
      </div>
      <button class="btn btn-primary btn-lg btn-block auth-btn" type="submit">${seller ? 'Create my store' : 'Create account'}</button>
    </form>${oneTap ? raw('</div>') : ''}
    <p class="auth-alt">Already have an account? <a href="/login">Sign in</a>.
      ${seller ? html`Just buying? <a href="/signup">Create a buyer account</a>.` : html`Want to sell? <a href="/signup?as=seller">Open a store</a>.`}</p>
  `)}
  ${seller ? raw(`<script>
(function(){
  var src=document.getElementById('f-company'),out=document.getElementById('store-link-url'),st=document.getElementById('store-link-state'),t;
  if(!src||!out)return;
  function upd(){
    var v=src.value.trim(); if(!v){out.textContent=location.host+'/your-company';st.textContent='';return;}
    clearTimeout(t);t=setTimeout(function(){
      fetch('/api/auth/check-slug?name='+encodeURIComponent(v),{headers:{accept:'application/json'}}).then(function(r){return r.json()}).then(function(d){
        out.textContent=d.url.replace(/^https?:\\/\\//,'');
        st.textContent=d.available?'\\u2713 available':'(taken \\u2014 we will use this variant)';
      }).catch(function(){});
    },250);
  }
  src.addEventListener('input',upd);upd();
})();
</script>`) : ''}`;
  return c.html(layout({ title: seller ? 'Open your store' : 'Create account', body, user: c.get('user'), csrf: c.get('csrf'), chrome: 'bare' }), status);
}

// ───────────────────────── slug helpers ─────────────────────────
async function slugTaken(db: D1Database, slug: string): Promise<boolean> {
  if (RESERVED.has(slug)) return true;
  return !!(await db.prepare('SELECT 1 FROM vendors WHERE slug = ?').bind(slug).first());
}

/** Resolves a unique, non-reserved slug for a company name (appends -2, -3, ...). */
export async function uniqueSlug(db: D1Database, name: string): Promise<{ slug: string; base: string; available: boolean }> {
  const base = slugify(name);
  if (!(await slugTaken(db, base))) return { slug: base, base, available: true };
  for (let i = 2; i < 500; i++) {
    const s = `${base.slice(0, 44)}-${i}`;
    if (!(await slugTaken(db, s))) return { slug: s, base, available: false };
  }
  return { slug: `${base.slice(0, 36)}-${Date.now().toString(36)}`, base, available: false };
}

app.get('/api/auth/check-slug', async (c) => {
  const name = (c.req.query('name') || '').trim().slice(0, 80);
  const origin = new URL(c.req.url).origin;
  if (!name) return c.json({ slug: '', available: false, reserved: false, url: origin + '/' });
  const r = await uniqueSlug(c.env.DB, name);
  return c.json({ name, slug: r.slug, base: r.base, available: r.available, reserved: RESERVED.has(r.base), url: `${origin}/${r.slug}`, host: new URL(c.req.url).host }, 200, { 'Cache-Control': 'no-store' });
});

// ───────────────────────── login ─────────────────────────
app.get('/login', async (c) => {
  const user = c.get('user');
  const next = safeNext(c.req.query('next'));
  if (user) return c.redirect(homeFor(user.role, next, !!user.is_super));
  const q = (k: string) => (c.req.query(k) || '').slice(0, 300);
  const other = await otherAccount(c); // inside a vendor app: the account used in another store's app
  c.header('Cache-Control', 'no-store');
  return c.html(renderLogin(c, { next, errors: q('err') ? [q('err')] : [], msg: q('msg'), other }));
});

app.post('/login', async (c) => {
  const form = await c.req.parseBody();
  const ident = String(form.username ?? '').trim().toLowerCase().slice(0, 120);
  const password = String(form.password ?? '').slice(0, 200);
  const next = safeNext(form.next);
  if (!ident || !password) return c.html(renderLogin(c, { errors: ['Enter your email/username and password.'], username: ident, next }), 400);

  const rlKey = `rl:login:${ip(c)}:${ident}`;
  const fails = parseInt((await c.env.KV.get(rlKey)) || '0', 10);
  if (fails >= MAX_LOGIN_FAILS) {
    return c.html(renderLogin(c, { errors: ['Too many failed attempts. Please try again in 15 minutes.'], username: ident, next }), 429);
  }

  const u = await c.env.DB.prepare(
    "SELECT id, password_hash, salt, role, is_super, COALESCE(status,'active') AS status FROM users WHERE lower(email) = ?1 OR lower(username) = ?1",
  ).bind(ident).first<{ id: number; password_hash: string; salt: string; role: SessionUser['role']; is_super: number; status: string }>();
  // Always run a derivation so unknown users cost the same as known ones.
  const ok = u ? await verifyPassword(password, u.password_hash, u.salt) : (await verifyPassword(password, 'x', 'AAAAAAAAAAAAAAAAAAAAAA=='), false);
  if (!u || !ok) {
    await c.env.KV.put(rlKey, String(fails + 1), { expirationTtl: LOGIN_WINDOW });
    return c.html(renderLogin(c, { errors: ['Incorrect email/username or password.'], username: ident, next }), 401);
  }
  await c.env.KV.delete(rlKey);
  if (u.status !== 'active') {
    const msg = u.status === 'pending'
      ? (u.role === 'admin' ? 'Your admin account is awaiting approval by the main admin. You will be able to sign in once it is approved.' : 'Your account is awaiting approval.')
      : u.status === 'rejected' ? 'This account request was not approved. Contact the main admin if you think this is a mistake.'
      : 'This account has been suspended. Please contact B Luxury support.';
    return c.html(renderLogin(c, { errors: [msg], username: ident, next }), 403);
  }
  await createSession(c, u.id);
  try { await c.env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(u.id).run(); } catch { /* ignore */ }
  return c.redirect(homeFor(u.role, next, u.is_super === 1), 303);
});

// ───────────────────────── signup ─────────────────────────
app.get('/signup', (c) => {
  const user = c.get('user');
  if (user) return c.redirect(homeFor(user.role, null, !!user.is_super));
  const as = c.req.query('as') === 'seller' ? 'seller' : 'buyer';
  return renderSignup(c, { as, company: '', email: '', username: '', country: '', full_name: '', next: safeNext(c.req.query('next')) });
});

app.post('/signup', async (c) => {
  const f = await c.req.parseBody();
  const as: 'buyer' | 'seller' = f.as === 'seller' ? 'seller' : 'buyer';
  const form: SignupForm = {
    as,
    company: String(f.company ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
    email: String(f.email ?? '').trim().toLowerCase().slice(0, 120),
    username: String(f.username ?? '').trim().toLowerCase().slice(0, 30),
    country: String(f.country ?? '').slice(0, 60),
    full_name: String(f.full_name ?? '').trim().slice(0, 80),
    next: safeNext(f.next),
  };
  const password = String(f.password ?? '');
  const errors: string[] = [];
  if (as === 'seller' && form.company.length < 2) errors.push('Enter your company name (at least 2 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) errors.push('Enter a valid email address.');
  if (!/^[a-z0-9._-]{3,30}$/.test(form.username)) errors.push('Username must be 3-30 characters: letters, numbers, dot, dash or underscore.');
  if (password.length < 8) errors.push('Password must be at least 8 characters.');
  if (password.length > 200) errors.push('Password is too long.');
  if (form.country && !COUNTRIES.includes(form.country)) form.country = '';

  // Throttle account creation per IP.
  const rl = `rl:signup:${ip(c)}`;
  const made = parseInt((await c.env.KV.get(rl)) || '0', 10);
  if (made >= 10) errors.push('Too many sign-ups from this address. Please try again later.');

  if (!errors.length) {
    const dup = await c.env.DB.prepare('SELECT email, username FROM users WHERE lower(email) = ? OR lower(username) = ?').bind(form.email, form.username).all<{ email: string; username: string }>();
    for (const r of dup.results) {
      if (r.email.toLowerCase() === form.email) errors.push('An account with this email already exists.');
      if (r.username.toLowerCase() === form.username) errors.push('This username is taken.');
    }
  }
  if (errors.length) return renderSignup(c, form, [...new Set(errors)], 400);

  const { hash, salt } = await hashPassword(password);
  const role = as === 'seller' ? 'vendor' : 'buyer';
  let userId: number;
  try {
    const res = await c.env.DB.prepare(
      'INSERT INTO users (email, username, password_hash, salt, role, full_name, country, signup_ip) VALUES (?,?,?,?,?,?,?,?)',
    ).bind(form.email, form.username, hash, salt, role, as === 'seller' ? form.company : (form.full_name || null), form.country || null, ip(c)).run();
    userId = res.meta.last_row_id as number;
  } catch {
    return renderSignup(c, form, ['Email or username is already registered.'], 400);
  }

  if (as === 'seller') {
    let created = false;
    let vendorId = 0;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const { slug } = await uniqueSlug(c.env.DB, form.company);
      try {
        await c.env.DB.prepare("INSERT INTO vendors (user_id, slug, company_name, country, approval_status, theme_color) VALUES (?,?,?,?,'pending','#0a5c4c')")
          .bind(userId, slug, form.company, form.country || null).run();
        created = true;
        vendorId = (await c.env.DB.prepare('SELECT id FROM vendors WHERE user_id = ?').bind(userId).first<{ id: number }>())?.id ?? 0;
      } catch { /* slug race: retry */ }
    }
    if (!created) {
      await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
      return renderSignup(c, form, ['Could not create your store. Please try again.'], 500);
    }
    await notifySupers(c.env.DB, 'business.pending', `New business awaiting approval: ${form.company}`, `/admin/main/businesses/${vendorId}`, c.env);
  }

  await c.env.KV.put(rl, String(made + 1), { expirationTtl: 3600 });
  try { await c.env.EVENTS.send({ type: 'user.signup', userId }); } catch { /* queue optional locally */ }
  await createSession(c, userId);
  try { await c.env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(userId).run(); } catch { /* ignore */ }
  // offer "Turn on fingerprint / Face ID" on the first page after creating the account
  setCookie(c, 'bl_pk_offer', '1', { path: '/', sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: 600 });
  return c.redirect(role === 'vendor' ? '/seller?welcome=1' : (form.next || '/'), 303);
});

// ───────────────────────── staff admin self-registration ─────────────────────────
interface AdminReg { email: string; username: string }
function renderAdminRegister(c: any, f: AdminReg, errors: string[] = [], status = 200) {
  const body = authShell(html`
    <a class="auth-brand" href="/"><img src="/img/logo-bluxury.png" alt="" width="44" height="44"><span><b>B</b> Luxury</span></a>
    <h1>Request admin access</h1>
    <p class="auth-sub">Staff accounts must be approved by the main admin before you can sign in.</p>
    ${errorBox(errors)}
    <form method="post" action="/admin/register" novalidate>
      <input type="hidden" name="_csrf" value="${c.get('csrf')}">
      ${field('Email', 'email', { type: 'email', value: f.email, required: true, autocomplete: 'email', max: 120 })}
      ${field('Username', 'username', { value: f.username, required: true, min: 3, max: 30, autocomplete: 'username', hint: 'Letters, numbers, dot, dash and underscore (3-30 characters).' })}
      ${field('Password', 'password', { type: 'password', required: true, min: 10, max: 200, autocomplete: 'new-password', hint: 'At least 10 characters.' })}
      ${field('Confirm password', 'password2', { type: 'password', required: true, min: 10, max: 200, autocomplete: 'new-password' })}
      <button class="btn btn-primary btn-lg btn-block auth-btn" type="submit">Request access</button>
    </form>
    <p class="auth-alt">Already approved? <a href="/login">Sign in</a>.</p>
  `);
  return c.html(layout({ title: 'Request admin access', body, user: c.get('user'), csrf: c.get('csrf'), chrome: 'bare', head: raw('<meta name="robots" content="noindex">') }), status);
}

app.get('/admin/register', (c) => renderAdminRegister(c, { email: '', username: '' }));

app.post('/admin/register', async (c) => {
  const f = await c.req.parseBody();
  const form: AdminReg = {
    email: String(f.email ?? '').trim().toLowerCase().slice(0, 120),
    username: String(f.username ?? '').trim().toLowerCase().slice(0, 30),
  };
  const password = String(f.password ?? '');
  const errors: string[] = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email)) errors.push('Enter a valid email address.');
  if (!/^[a-z0-9._-]{3,30}$/.test(form.username)) errors.push('Username must be 3-30 characters: letters, numbers, dot, dash or underscore.');
  if (password.length < 10) errors.push('Password must be at least 10 characters.');
  if (password.length > 200) errors.push('Password is too long.');
  if (password !== String(f.password2 ?? '')) errors.push('The two passwords do not match.');
  const rl = `rl:adminreg:${ip(c)}`;
  const made = parseInt((await c.env.KV.get(rl)) || '0', 10);
  if (made >= 5) errors.push('Too many requests from this address. Please try again later.');
  if (!errors.length) {
    const dup = await c.env.DB.prepare('SELECT email, username FROM users WHERE lower(email) = ? OR lower(username) = ?').bind(form.email, form.username).all<{ email: string; username: string }>();
    for (const r of dup.results) {
      if (r.email.toLowerCase() === form.email) errors.push('An account with this email already exists.');
      if (r.username.toLowerCase() === form.username) errors.push('This username is taken.');
    }
  }
  if (errors.length) return renderAdminRegister(c, form, [...new Set(errors)], 400);

  const { hash, salt } = await hashPassword(password);
  let id = 0;
  try {
    const res = await c.env.DB.prepare(
      "INSERT INTO users (email, username, password_hash, salt, role, status, signup_ip) VALUES (?,?,?,?,'admin','pending',?)",
    ).bind(form.email, form.username, hash, salt, ip(c)).run();
    id = res.meta.last_row_id as number;
  } catch {
    return renderAdminRegister(c, form, ['Email or username is already registered.'], 400);
  }
  await c.env.KV.put(rl, String(made + 1), { expirationTtl: 3600 });
  await notifySupers(c.env.DB, 'admin.pending', `New admin awaiting approval: ${form.username} (${form.email})`, '/admin/main/admins?status=pending', c.env);
  void id;
  const body = authShell(html`
    <a class="auth-brand" href="/"><img src="/img/logo-bluxury.png" alt="" width="44" height="44"><span><b>B</b> Luxury</span></a>
    <h1>Awaiting main admin approval</h1>
    <div class="alert alert-ok" role="status"><p>Thanks, <strong>${form.username}</strong>. Your request was sent to the main admin. You cannot sign in until it is approved.</p></div>
    <p class="auth-alt"><a href="/login">Back to sign in</a></p>
  `);
  return c.html(layout({ title: 'Awaiting approval', body, user: c.get('user'), csrf: c.get('csrf'), chrome: 'bare', head: raw('<meta name="robots" content="noindex">') }));
});

// ───────────────────────── logout ─────────────────────────
app.get('/logout', async (c) => {
  await destroySession(c);
  return c.redirect('/', 303);
});
app.post('/logout', async (c) => {
  if (c.get('user') && !(await verifyCsrf(c))) return c.json({ error: 'Invalid CSRF token' }, 403);
  await destroySession(c);
  return c.redirect('/', 303);
});

export default app;
