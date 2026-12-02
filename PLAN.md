# B Luxury — Multi-vendor B2B/B2C Marketplace on Cloudflare

Alibaba-inspired (layout/flows only — original brand, no Alibaba logos/images/text copied).

## Research findings (live Alibaba.com, Dec 2026)
- **Home**: top promo bar, logo + big search (text / image search / file search) with tabs Products | Manufacturers | Worldwide, AI Mode; header: deliver-to, language/currency, cart, messages, orders, sign-in, "Create account"; sub-nav: All categories, Verified manufacturers, Dropshipping, Help Center, Sell on platform; "Request for Quotation", "Fast customization"; category rail (~40 top categories); "Frequently searched" tiles; "Hot-sellers"/"Recommended for your business" product grids with `MOQ` + `% off`; top-ranking / supplier showcase cards.
- **Search results**: filter chips (Trade Assurance, Instant order, MOQ<=5, Verified supplier, 5+ yrs, 4.5+ rating, Fast customization…) + "More filters"; product card = image, title, delivery date, price (range / struck-through old price / % off), `Min. order`, `N sold`, supplier name, years, country, rating (reviews), `Add to cart`, `Chat now`, compare checkbox; pagination; tabs Products/Suppliers.
- **Product detail**: breadcrumb, gallery thumbs + zoom, title, sold count, **tiered price** (20-99 / 100-199 / >=200), sample price + "Get sample", variant pickers (color/design), shipping box, order protection (Trade Assurance), refund policy, `Send inquiry` + `Chat now`, supplier card (verified, yrs, revenue, response time, on-time %, store rating, customization), specs, reviews, similar products, compare.
- **Supplier storefront** (`name.en.alibaba.com`): banner, verified badge, yrs, location, main categories, nav (Home | Products | Company profile | Customized service | Exhibition), in-store search, Contact supplier / Chat now, certificates, staff count.
- **Others**: RFQ (post requirement -> suppliers quote), cart grouped by supplier, checkout w/ address + shipping + secure payment, orders & tracking, inquiries/messages, wishlist, account, seller center.

## Our product: "B Luxury"
Multi-vendor: any business signs up -> gets a public store at `https://<host>/<company-slug>` with full storefront (home, products, profile, custom service, contact, reviews) using their own uploaded photos (R2).

## Cloudflare architecture (all features used)
| Need | Service |
|---|---|
| App/SSR/API | **Workers** + Hono (single Worker, TypeScript), static assets binding |
| Relational data | **D1** (SQLite/libSQL-compatible SQL) binding `DB` |
| Images/files | **R2** bucket binding `MEDIA` (served via `/media/*` w/ cache headers) |
| Sessions, cache, rate-limit counters | **KV** binding `KV` |
| Cart (per user), Chat rooms (WebSocket hibernation), Inventory/OrderLock | **Durable Objects**: `CartDO`, `ChatRoomDO`, `InventoryDO` |
| Async: order emails, search index, notifications | **Queues** `EVENTS` + consumer |
| AI search, description writer, image alt, recommendations | **Workers AI** `AI` (+ **Vectorize** `VECTORS` for semantic search, optional binding) |
| Analytics | **Analytics Engine** `ANALYTICS` |
| Image resize | **Cloudflare Images / cf.image transforms** via `/img/*` |
| Cron | **Cron Triggers** (nightly ranking/stat recompute) |
| Security | Turnstile (optional env), rate limit, CSP headers |
| CI/CD | GitHub Actions + `wrangler deploy` |

Passwords: PBKDF2-SHA256 (WebCrypto), 100k iterations, per-user salt. Sessions: opaque token cookie `bl_session` (HttpOnly, Secure, SameSite=Lax) stored in KV (30d).
Payments: **simulated Trade-Assurance escrow** only (no real card handling).

## Routes (reserved words cannot be company slugs — see `src/lib/reserved.ts`)
Marketplace: `/`, `/categories`, `/c/:slug`, `/search`, `/p/:id/:slug?`, `/suppliers`, `/compare`, `/rfq`, `/rfq/new`, `/rfq/:id`, `/cart`, `/checkout`, `/orders`, `/orders/:id`, `/wishlist`, `/messages`, `/messages/:id`, `/account`, `/login`, `/signup`, `/logout`, `/help`, `/dropshipping`, `/verified`.
Seller center: `/seller` (dashboard), `/seller/products`, `/seller/products/new`, `/seller/products/:id/edit`, `/seller/orders`, `/seller/rfq`, `/seller/inquiries`, `/seller/store` (branding, banner, logo, about), `/seller/analytics`, `/seller/onboarding`.
Vendor public store: `/:slug`, `/:slug/products`, `/:slug/products/:categorySlug`, `/:slug/profile`, `/:slug/custom`, `/:slug/contact`, `/:slug/reviews`.
Admin: `/admin`, `/admin/vendors`, `/admin/products`, `/admin/orders`, `/admin/categories`.
API (JSON): `/api/*` (see per-module). Media: `/media/*`, WS: `/ws/chat/:conversationId`.

## Vendor onboarding flow (key requirement)
1. `/signup?as=seller` -> business name, email, username, password -> creates user(role=vendor)+vendor(slug from company name, unique, not reserved).
2. Login -> redirect `/seller` with banner **"Your store link: https://host/<slug>"** + copy/share button, QR.
3. Seller adds logo/banner/photos/products; link works for anonymous visitors showing only that vendor's catalog.

## Team / ownership (each agent edits ONLY its files)
| Agent | Owns | Delivers |
|---|---|---|
| A1 Core & Data | `src/index.ts`, `src/lib/*`, `src/middleware/*`, `src/routes/auth.ts`, `src/routes/media.ts`, `migrations/*`, `seed/*`, `wrangler.jsonc`, `tsconfig.json` | auth, sessions, helpers, R2 media serving/upload, seed script generating categories + ~8 vendors + ~80 products with generated SVG images uploaded to local R2 |
| A2 Marketplace UI | `src/views/layout.ts`, `src/views/ui.ts`, `src/routes/market.ts`, `public/css/*`, `public/js/market.js` | design system (Alibaba-like orange/white modern look), home, categories, search/filters, product detail, suppliers list, compare, help, static pages |
| A3 Seller Center & Stores | `src/routes/seller.ts`, `src/routes/store.ts`, `src/views/seller/*`, `src/views/store/*`, `public/js/seller.js` | vendor signup, dashboard w/ store link, product CRUD+image upload to R2, store customization, public `/:slug` storefront |
| A4 Buyer Flows & Durable Objects | `src/routes/buyer.ts`, `src/do/*`, `src/views/buyer/*`, `public/js/buyer.js` | cart (CartDO), checkout, orders, simulated Trade Assurance, RFQ, inquiries, chat (ChatRoomDO WS), wishlist, reviews, account |
| A5 Platform, AI, Admin, QA & Deploy | `src/routes/admin.ts`, `src/routes/api.ts`, `src/queue/*`, `src/ai/*`, `src/views/admin/*`, `scripts/*`, `.github/*`, `README.md`, `test/*` | admin, Workers AI/Vectorize search + "AI mode", Queues consumer, cron, analytics, deploy scripts, smoke tests, README |

Shared contract (I wrote; agents MUST NOT change signatures, may append): `src/types.ts` (Env, helpers), `migrations/0001_init.sql` (schema; A1 may add `0002+`), `src/lib/html.ts` (`html` tagged template with auto-escape), route modules each `export default new Hono<AppEnv>()`.
Each page = server-rendered HTML via `layout({title, body, user, ...})` from `src/views/layout.ts` (A2 owns; until it exists stub is provided).

Quality bar: responsive (mobile first), accessible, no external CDN deps (everything self-contained), XSS-safe, CSRF-safe (SameSite + origin check on POST), all money in USD cents.


## Seeding (A1)
Dev/demo only — `seed.sql` first DELETEs all marketplace data.
```
npm run db:seed:local                        # = node scripts/seed.mjs  (applies migrations, loads SQL into local D1, bulk-uploads SVGs to local R2; persist dir .wrangler/state)
node scripts/seed.mjs --persist-to .wrangler/state-a1   # custom persist dir (use the same --persist-to for `wrangler dev`)
node scripts/seed.mjs --generate-only        # only write seed/out/seed.sql, seed/out/media/*.svg, manifest.json
node scripts/seed.mjs --remote               # load into the deployed D1/R2 (careful)
```
Output: 81 categories (20 top-level + subs; `icon` = emoji), 9 vendors, 90 products (3 price tiers, variants, 2-5 SVG images each, 317 images), 212 reviews, 6 orders for buyer@demo.test, 4 RFQs (+quotes), 1 conversation, page views. All art is generated (seed/svg.mjs), keys `vendors/<vendorId>/{logo,banner}.svg` and `vendors/<vendorId>/p<productId>-<n>.svg`, served via `/media/<key>`.
Accounts (demo password `Demo1234!`, override with DEMO_PASSWORD): admin `admin@bluxury.test` (password = ADMIN_PASSWORD env or random, printed by the script); buyers `buyer|maria|kenji|amara|lars@demo.test`; vendors `<username>@demo.test` with usernames skyline, lumen, atelier, verdant, forge, aurora, summit, orbit, harbor (stores /skyline-watches, /lumen-electronics, /atelier-bags, /verdant-home, /forge-industrial, /aurora-beauty, /summit-sports, /little-orbit-toys, /harbor-pack).

### Core helpers (A1)
- `src/lib/session.ts`: `requireUser`, `requireRole('vendor'|'admin'|'buyer')` (admin passes too), `csrfCheck` middleware, `verifyCsrf(c)`, `createSession/destroySession`. CSRF token: hidden field `_csrf` (value `c.get('csrf')`) or header `X-CSRF-Token`. Anonymous requests have `csrf=''`.
- `src/lib/auth.ts`: `hashPassword`, `verifyPassword`, `randomToken`, `timingSafeEqual`. `src/routes/auth.ts` also exports `uniqueSlug(db, name)`.
- Upload: `POST /api/upload` multipart field `file` (+ `X-CSRF-Token` header), vendor/admin, JPEG/PNG/WebP/GIF <=5MB -> `{key,url}` stored at `vendors/<vendorId>/<uuid>.<ext>`. Serve with `/media/<key>` or `/img/<key>?w=400` (cf.image in production).
- Security: all unsafe-method requests are Origin/Host checked globally; CSP allows inline script/style (no external origins).
