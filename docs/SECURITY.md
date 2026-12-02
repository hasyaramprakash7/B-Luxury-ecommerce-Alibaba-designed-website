# Security model

## Authentication and passwords
* Passwords are hashed with **PBKDF2-SHA256, 100,000 iterations, 16-byte random salt** (WebCrypto, `src/lib/auth.ts`). Only the hash and salt are stored; no plaintext or reversible copy exists, so **no one — including the main admin — can read an existing password**. That is deliberate: it protects users who reuse passwords elsewhere.
* The only passwords ever shown in readable form are (a) a **temporary password** generated when the main admin creates an admin or resets one's password (displayed once, `no-store`), and (b) the shared password of the **seeded demo accounts**, shown on the main admin's *Demo logins* page from a Worker secret.
* Login accepts email or username. Failed logins are rate-limited (8 per 15 min per IP + username); signups are limited per IP (10/hour; staff-admin registration 5/hour).

## Sessions
* Opaque random token in cookie `bl_session` (HttpOnly, Secure on https, SameSite=Lax, 30 days) → session record in KV.
* Accounts whose `status` is `pending`, `rejected` or `suspended` are treated as signed out. Reset-password, suspend and remove write a `revoke:<userId>` stamp so existing sessions die immediately.

## CSRF and request origin
* Every unsafe method (POST/PUT/PATCH/DELETE) is checked in middleware against `Origin`/`Referer`/`Sec-Fetch-Site` (cross-origin → 403), and form posts also carry a per-session `_csrf` token (`X-CSRF-Token` for fetch). Anonymous cart actions rely on the origin check because no session exists yet.

## Authorisation
| Role | Can |
|---|---|
| anonymous | browse approved stores, search, view products; add to cart (anonymous cart) |
| buyer | cart, checkout, orders, reviews (verified purchase), chat, RFQ, wishlist |
| vendor | everything on **own** data only (every id is ownership-checked); store hidden until approved |
| staff admin (`role=admin`, active) | moderate products/orders/categories, view audit; **cannot** approve businesses/admins or open `/admin/main/*` |
| main admin (`is_super=1`) | everything above + approve/reject/suspend/reinstate/remove businesses, manage admins, users, demo logins, full audit |

## Approval workflow
* New seller → `approval_status = pending`: store and products are invisible to the public (404 "awaiting approval" page, `noindex`), owner can preview and prepare content. Reject sets a visible reason; the seller may edit and resubmit.
* New staff admin → `users.status = pending`: cannot sign in until approved.
* Every admin action is written to `audit_log` and notifies the affected user.

## Input and output safety
* HTML is produced with an auto-escaping template (`src/lib/html.ts`); raw HTML only via explicit `raw()`.
* SQL uses bound parameters everywhere; `LIKE` wildcards are escaped.
* Uploads (`/api/upload`): vendor/admin only, max 5 MB, magic-byte sniffing (JPEG/PNG/GIF/WebP only; **SVG and text rejected**), stored under `vendors/<vendorId>/<uuid>.<ext>`, served with correct type and `nosniff`.
* Seeded SVGs are served with a sandboxing CSP.
* `?next=` redirects only accept same-site paths.

## Response headers
CSP (self + data: images + wss), `X-Frame-Options`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, HSTS on https. Private pages are `no-store`; the service worker never caches account, seller, admin, checkout or API responses.

## Secrets and configuration
| Item | Where |
|---|---|
| Cloudflare login | `wrangler login` (OAuth, stored by Wrangler in your user profile) or `CLOUDFLARE_API_TOKEN` in CI |
| `DEMO_PASSWORD`, `DEMO_ADMIN_PASSWORD` | Worker secrets (`wrangler secret put …`) — optional, only to show demo logins |
| `TURNSTILE_SECRET` | optional Worker secret if you add Turnstile |
| Main admin password | only the PBKDF2 hash in D1; created by `scripts/create-superadmin.mjs` from environment variables |
| Resource IDs (D1/KV) in `wrangler.jsonc` | identifiers, not secrets |

Nothing secret is committed. `.gitignore` excludes `.dev.vars`, `.env`, `credentials.local.txt`, `docs/*.local.md`, `seed/out`, `seed/photos`.

## Known limitations / recommended hardening
1. The main admin password was chosen as a short numeric value. **Change it to a long random passphrase** (re-run `create-superadmin.mjs` with a new `SUPERADMIN_PASSWORD`).
2. Add **two-factor auth** and a password-reset-by-email flow (email sending is not configured).
3. Put **Turnstile** on signup/login and enable Cloudflare WAF rate-limiting rules for `/login`, `/signup`, `/api/*`.
4. Tighten CSP with nonces (inline scripts/styles are currently allowed for same-origin simplicity).
5. Payments are **simulated escrow**; integrate a real PSP (Stripe, Razorpay…) before taking money.
6. Delete or rotate the demo accounts before a real launch.
