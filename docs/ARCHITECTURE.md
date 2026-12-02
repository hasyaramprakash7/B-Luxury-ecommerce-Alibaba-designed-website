# Architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    B[Browser / Shopper app]
    S[Seller app]
    A[Admin app]
  end
  B & S & A -->|HTTPS| W
  subgraph Cloudflare
    W[Worker<br/>Hono router + SSR]
    ASSETS[(Static assets<br/>public/)]
    D1[(D1 SQL<br/>bluxury-db)]
    R2[(R2 bucket<br/>bluxury-media)]
    KV[(KV<br/>sessions, rate limits, cache)]
    DO1[[CartDO]]
    DO2[[ChatRoomDO]]
    DO3[[InventoryDO]]
    Q[[Queue<br/>bluxury-events]]
    AI[Workers AI]
    AE[Analytics Engine]
    CRON[Cron 03:00 UTC]
  end
  W --- ASSETS
  W --> D1
  W --> R2
  W --> KV
  W --> DO1 & DO2 & DO3
  DO1 & DO2 & DO3 --> D1
  W --> Q --> W
  W --> AI
  Q --> AE
  CRON --> W
```

One Worker (`src/index.ts`) serves everything: HTML pages (server-rendered), JSON APIs, media streaming, WebSockets (chat), the queue consumer and the cron handler. Static files (CSS/JS/icons/service worker) come from the `ASSETS` binding.

## 2. Request lifecycle

1. **`securityHeaders`** (`src/middleware/security.ts`) — CSP, X-Frame-Options, nosniff, Referrer-Policy, HSTS; rejects cross-origin unsafe-method requests (Origin/Referer/Sec-Fetch-Site check).
2. **`sessionMiddleware`** (`src/middleware/session.ts`) — reads cookie `bl_session`, loads the session from KV, loads the user (+ vendor) from D1, sets `c.var.user` and `c.var.csrf`. Users whose `status` is not `active`, or whose session is older than a `revoke:<uid>` stamp, are treated as signed out.
3. **Route modules**, mounted in this order (order matters — the vendor storefront `/:slug` is last and falls through for reserved words):

| Order | Module | Responsibility |
|---|---|---|
| 1 | `pwa.ts` | manifests, `/sw.js`, `/offline`, `/apps` |
| 2 | `media.ts` | `/media/*` (R2 stream), `/img/*` (resize / static fallback), `POST /api/upload` |
| 3 | `auth.ts` | login, signup (buyer / seller), logout, `/admin/register`, slug check |
| 4 | `market.ts` | home, categories, search, product page, suppliers, compare, help |
| 5 | `api.ts` | JSON API, AI mode page, tracking, health |
| 6 | `admin.ts` (+ `admin-main.ts`) | staff admin + main admin console |
| 7 | `seller.ts` | seller center |
| 8 | `buyer.ts` | cart, checkout, orders, wishlist, messages, RFQ, account, WebSocket |
| 9 | `store.ts` | public vendor storefront `/:slug/*` |

4. **notFound** serves static assets (GET/HEAD only) or a 404 page.

## 3. Cloudflare services and their jobs

| Service | Binding | Used for |
|---|---|---|
| Workers | — | all compute (Hono, TypeScript, `nodejs_compat`) |
| Static assets | `ASSETS` | `public/` (css, js, icons, logo, service worker, offline page) |
| D1 | `DB` | all relational data (users, vendors, products, orders, …) |
| R2 | `MEDIA` | product/vendor images and uploads, served via `/media/<key>` with ETag, Range and immutable cache headers |
| KV | `KV` | sessions (30 days), login/signup rate limits, session-revocation stamps, cached category tree |
| Durable Objects | `CART`, `CHAT`, `INVENTORY` | per-user cart; per-conversation WebSocket chat (Hibernation API); per-product stock locking so two buyers can't oversell |
| Queues | `EVENTS` | async side effects: notifications, sold counts, analytics, vector indexing |
| Workers AI | `AI` | AI-mode search understanding, description writer, query suggestions (degrades gracefully if unavailable) |
| Vectorize | `VECTORS` (optional) | semantic product search — not provisioned yet; keyword fallback is used |
| Analytics Engine | `ANALYTICS` | event datapoints (`/api/track`, order events) |
| Cron Triggers | — | nightly (03:00 UTC): recompute ratings, trim page views/dedupe rows, refresh cached category list |

## 4. Durable Objects

| Class | ID | Purpose |
|---|---|---|
| `CartDO` | `u<userId>` or `a<cookieId>` (anonymous) | add / set / remove / clear / merge lines; `/priced` re-computes tier prices, MOQ and stock from D1 on every read (client prices are never trusted); anonymous cart merges into the user's cart after login |
| `InventoryDO` | `p<productId>` | serialises `reserve` / `release` / `commit` so stock updates are atomic (`UPDATE … WHERE stock >= qty`) |
| `ChatRoomDO` | `conv<conversationId>` | WebSocket Hibernation API: history on connect, live messages, typing, presence; persists to D1 `messages`; the Worker authorises the user as buyer or vendor owner before forwarding the upgrade |

## 5. Queue events (`src/types.ts → AppEvent`)

`order.created`, `order.status`, `product.upsert`, `message.new`, `rfq.created`, `user.signup`. The consumer (`src/queue/index.ts`) is idempotent via the `event_dedupe` table and retries with backoff (max 5 attempts).

## 6. Rendering model

Pages are plain server-rendered HTML built with an auto-escaping tagged template (`src/lib/html.ts`). `src/views/layout.ts` is the single shell (`chrome`: `market` | `seller` | `store` | `bare`; `app`: `shopper` | `seller` | `admin`). Components and the SVG icon set live in `src/views/ui.ts`. Progressive enhancement JS is small and per-area (`market.js`, `buyer.js`, `seller.js`, `pwa.js`). No external CDN or font is used (CSP: self only).

## 7. Multi-vendor model

* A seller signup creates `users(role=vendor)` + `vendors` with a unique `slug` (derived from the company name; reserved words in `src/lib/reserved.ts` are never allowed; clashes get `-2`, `-3`…).
* The public store is `/<slug>`; it only ever queries `products WHERE vendor_id = <that vendor>`.
* **Visibility rule** (one condition used in every public query): `v.status='active' AND v.approval_status='approved'`. Pending/rejected/suspended businesses are invisible to the public; the owner and admins can preview with a banner.

## 8. Folder structure

```
.
├─ wrangler.jsonc               Worker config + all bindings
├─ package.json  tsconfig.json
├─ README.md  PLAN.md  DESIGN-V2.md
├─ docs/                        this documentation
├─ migrations/                  D1 schema (0001 init, 0002 admin/audit, 0003 approvals)
├─ seed/                        demo catalogue data, SVG generators, photos.json (Pexels ids)
├─ scripts/
│  ├─ seed.mjs                  load demo data (local or --remote)
│  ├─ real-images.mjs           swap generated SVGs for real stock photos
│  ├─ create-superadmin.mjs     create/update the main admin from env vars
│  ├─ make-icons.mjs            generate PWA icons from the logo (sharp)
│  ├─ provision.mjs             create D1/KV/Queue/R2 and patch wrangler.jsonc
│  └─ deploy.ps1 / deploy.sh / rename-check.mjs
├─ public/
│  ├─ css/   app.css buyer.css seller.css store.css admin.css pwa.css
│  ├─ js/    market.js buyer.js seller.js pwa.js
│  ├─ img/   logo-bluxury.png logo.svg favicon.svg placeholder.svg
│  ├─ icons/ shopper|seller|admin PNG icons, apple-touch icons, favicon
│  └─ sw.js  offline.html
├─ src/
│  ├─ index.ts                  entry: middleware, route mounting, queue + cron exports
│  ├─ types.ts                  Env bindings, SessionUser, AppEvent, usd()
│  ├─ middleware/               security.ts, session.ts
│  ├─ lib/                      auth.ts (PBKDF2) session.ts html.ts reserved.ts approval.ts
│  ├─ routes/                   pwa media auth market api admin admin-main seller buyer store
│  ├─ views/                    layout.ts ui.ts + admin/ buyer/ seller/ store/
│  ├─ do/                       cart.ts chat.ts inventory.ts pricing.ts
│  ├─ queue/index.ts            queue consumer + cron
│  └─ ai/index.ts               Workers AI / Vectorize helpers
├─ test/smoke.mjs               end-to-end smoke test (14 checks)
└─ .github/workflows/deploy.yml typecheck + deploy on push to main
```

## 9. Money, time and IDs

Money is stored as integer **US cents**; `usd(cents)` formats it. Timestamps are SQLite `datetime('now')` (UTC). IDs are integer autoincrement; R2 keys look like `vendors/<vendorId>/p<productId>-<n>.jpg`.
