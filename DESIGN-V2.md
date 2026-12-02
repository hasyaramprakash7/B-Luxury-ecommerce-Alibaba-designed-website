# B Luxury v2 — Luxury redesign, installable apps, main admin & approvals

## 1. Brand palette (sampled from the real logo `public/img/logo-bluxury.png`)
Light mode is the default and uses a **white** page background. Orange is gone: primary = emerald green from the logo, accent = logo gold.

| Token | Value | Use |
|---|---|---|
| `--brand` | `#0a5c4c` | primary buttons, links, active states |
| `--brand-600` | `#084a3d` | hover |
| `--brand-700` | `#033c2f` | pressed, dark bars |
| `--brand-900` | `#012d24` | deepest emerald (headers/hero/footer) |
| `--brand-400` | `#1b8974` | glow / secondary emerald |
| `--brand-100` | `#d8ece5`, `--brand-50` `#eef6f3` | tints, chips, hover rows |
| `--gold` | `#b78d44` | accents, badges, ratings, dividers |
| `--gold-bright` | `#f1c56c` | gold highlights on dark, gradient end |
| `--gold-deep` | `#976f2e` | gold text on white (AA contrast) |
| `--gold-50` | `#fbf5e8` | gold tint |
| `--bg` | `#ffffff` | page |
| `--surface` | `#f6f9f8` | cards/sections alt |
| `--text` | `#0b1f1a` | body |
| `--muted` | `#5b6f68` | secondary text |
| `--line` | `#e3ece8` | borders |
| danger / ok / warn | `#b3261e` / `#0a7a4d` / `#9a6700` | status |

Dark theme (`[data-theme="dark"]`, also follows `prefers-color-scheme` until the user picks): `--bg #04140f`, `--surface #0a231b`, `--text #eaf3ef`, `--muted #9db3ab`, `--line #17382d`, `--brand #2fb596` (lighter emerald for contrast), gold unchanged.
Luxury feel: generous whitespace, thin gold hairlines (`1px var(--gold)`), emerald→deep-emerald gradients for hero/footer/top bar, serif display headings (`Georgia, 'Times New Roman', serif` — no external fonts), 10–14px radii, soft emerald-tinted shadows, subtle motion (respect `prefers-reduced-motion`). Gold gradient for premium badges: `linear-gradient(135deg,#f1c56c,#b78d44 55%,#976f2e)`.
**Theme toggle**: replace the old black/white control with a refined sun/moon pill switch (accessible `button[role=switch]`, persisted in `localStorage` with try/catch, applied before paint by a tiny inline script to avoid flash).

## 2. Three installable apps (PWA) — "web app + mobile app"
| App | Name | Manifest | scope / start_url | theme |
|---|---|---|---|---|
| Shopper (buyers) | B Luxury | `/manifest/shopper.webmanifest` | `/` , `/?source=pwa` | emerald |
| Seller (vendors) | B Luxury Seller | `/manifest/seller.webmanifest` | `/seller`, `/seller?source=pwa` | emerald + gold "S" ribbon |
| Admin | B Luxury Admin | `/manifest/admin.webmanifest` | `/admin`, `/admin?source=pwa` | deep emerald + gold "A" ribbon |

- One service worker file `/sw.js` (served with `Service-Worker-Allowed: /`, no-cache) registered by `public/js/pwa.js` with the scope matching the current app (`/`, `/seller/`, `/admin/`). Strategy: network-first for HTML with `/offline` fallback, cache-first for `/css /js /img /icons` and `/media` (size-limited), never cache POST/auth/API/`/ws`.
- Icons generated from the logo with `sharp` by `scripts/make-icons.mjs` into `public/icons/` (192, 512, maskable-512, apple-touch 180, favicon 32; seller/admin variants with a gold ribbon letter). Committed PNGs.
- Install UX: `public/js/pwa.js` captures `beforeinstallprompt`, shows any element with `[data-install]`; iOS/Safari shows an "Add to Home Screen" instruction sheet; hides when already installed (`display-mode: standalone`).
- Download buttons: header "Get the app" button (market chrome), footer app badges, home page app banner, seller center + admin sidebars ("Install Seller app" / "Install Admin app"), and the dedicated page **`/apps`** with 3 cards (Shopper / Seller / Admin): each explains who it is for, has Install button (works for the card's own app when opened in that scope; otherwise opens `/seller?install=1` or `/admin?install=1` which shows an install banner) + QR/link copy.
- Layout contract (B1 implements): `LayoutOpts.app?: 'shopper'|'seller'|'admin'` (default: `chrome==='seller' ? 'seller' : 'shopper'`; admin pages pass `app:'admin'`). Layout emits `<link rel="manifest">` for that app, `<meta name="theme-color">`, `apple-touch-icon`, `viewport-fit=cover`, loads `/js/pwa.js` (defer) and `/css/pwa.css`.

## 3. Main admin (super admin) & approvals
- Schema (migrations/0003_approvals.sql, already written): `vendors.approval_status` (pending|approved|rejected), `approval_note/approved_at/approved_by`; `users.status` (active|pending|rejected|suspended), `users.is_super`, `approved_by/approved_at/last_login_at/signup_ip`. Public queries already require `v.approval_status='approved'`.
- **Main admin** = user with `is_super=1` (role stays `admin`). Created by `scripts/create-superadmin.mjs` from env `SUPERADMIN_USERNAME` / `SUPERADMIN_PASSWORD` (never hard-coded or committed). Logs in at `/login` with that username.
- **Business (vendor) approval**: new seller signup => `approval_status='pending'`. The seller can log in, finish profile/products, sees an "Awaiting approval" banner in the Seller app; **public store `/:slug` and their products stay hidden (friendly "pending approval" page; owner/admins can preview) until the main admin approves.** Rejected => banner with reason; they can edit and resubmit.
- **Staff admins**: self-register at `/admin/register` (email, username, password) => `users.status='pending'`, cannot sign in until the main admin approves. Staff admins moderate products/orders/categories but cannot approve businesses/admins or see the main-admin pages.
- **Main admin console** `/admin/main` (guarded by `is_super=1`): overview counters; **Businesses** (filter by status, search, details incl. email/phone/country/created/last login/signup IP, Approve / Reject (with note) / Suspend / Reinstate / Remove); **Admins** (email, username, status, last login; Approve / Reject / Suspend / Remove; **Create admin** with generated password; **Reset password** shows a new temporary password ONCE); **Users** (buyer accounts list with email/username/status, suspend/remove); **Audit log**. All actions CSRF-protected, written to `audit_log`, and notify the affected user.
- **Passwords are never stored in readable form** (PBKDF2 hashes only; no reversible/plaintext storage, nothing sensitive in the repo). "See every admin's credentials" is satisfied by: email + username always visible, plus create/reset flows that reveal the temporary password once to the main admin.

## 4. Responsive & usability bar
Breakpoints 360 / 480 / 768 / 1024 / 1280. No horizontal page scroll at 360px on any page. Touch targets >= 44px, visible focus rings, `aria-*` labels, sticky mobile bottom nav & action bars (add-to-cart / checkout), tables collapse to cards on mobile, forms single-column on mobile, skeleton/empty/error states, `env(safe-area-inset-*)` support for installed apps. Consistent components everywhere (buttons, inputs, chips, badges, tables, alerts, tabs, pagination, modals/sheets).

## 5. Icons
Replace emoji category icons and ad-hoc glyphs with one coherent inline-SVG **line icon set** (24px grid, 1.75 stroke, rounded caps, `currentColor`) exported from `src/views/ui.ts` `icon(name)`; 20 category icons mapped by category slug (`categoryIcon(slug)`); utility icons (search, cart, user, heart, chat, bell, orders, store, shield, truck, check, star, download, install, sun, moon, menu, close, chevron, filter, grid, compare, qr, copy, share, upload, trash, edit, plus, minus, settings, chart, box, tag, globe, lock, mail, phone, location, clock, badge-check, lightning, rfq).

## 6. File ownership (v2 round — edit ONLY your files)
| Agent | Owns |
|---|---|
| B1 Design system + marketplace | `src/views/layout.ts`, `src/views/ui.ts`, `src/routes/market.ts`, `public/css/app.css`, `public/js/market.js`, `public/img/*` (static), theme toggle, icons, home/search/product/suppliers/help pages |
| B2 Apps (PWA) | `src/routes/pwa.ts`, `public/js/pwa.js`, `public/css/pwa.css`, `public/sw.js`, `public/offline.html`, `public/icons/*`, `scripts/make-icons.mjs`, `/apps` page |
| B3 Main admin & approvals | `src/routes/admin.ts`, `src/views/admin/*`, `public/css/admin.css`, `src/routes/auth.ts`, `src/lib/auth.ts`, `src/lib/session.ts`, `src/middleware/*`, `src/routes/store.ts` (pending-store page only), `scripts/create-superadmin.mjs`, `seed/*` & `scripts/seed.mjs`, `migrations/0004+` |
| B4 Re-skin & responsive of buyer/seller/store | `src/routes/buyer.ts`, `src/views/buyer/*`, `public/css/buyer.css`, `public/js/buyer.js`, `src/routes/seller.ts`, `src/views/seller/*`, `public/css/seller.css`, `public/js/seller.js`, `src/views/store/*`, `public/css/store.css`, (store.ts markup/CSS only, B3 owns its logic) |
