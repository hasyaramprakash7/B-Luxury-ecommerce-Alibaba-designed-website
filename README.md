# B Luxury

A multi-vendor B2B/B2C marketplace running entirely on Cloudflare (Workers + Hono, D1, R2, KV, Durable Objects, Queues, Workers AI, Vectorize, Analytics Engine). Every business that signs up gets a public storefront at `https://<host>/<company-slug>`.

## Architecture

```mermaid
flowchart LR
  B[Browser] --> W[Worker - Hono SSR]
  W -->|static| A[(Assets /public)]
  W --> D1[(D1 database)]
  W --> R2[(R2 media)]
  W --> KV[(KV sessions, cache, rate limits)]
  W --> DO1[CartDO]
  W --> DO2[ChatRoomDO - WebSocket]
  W --> DO3[InventoryDO]
  W -->|events| Q[[Queue bluxury-events]]
  Q --> C[Queue consumer]
  C --> D1
  C --> AI[Workers AI embeddings]
  AI --> V[(Vectorize index)]
  W --> AI2[Workers AI llama-3.1-8b]
  W --> V
  W --> AE[(Analytics Engine)]
  CR[Cron 03:00 UTC] --> C2[Nightly recompute]
  C2 --> D1
  C2 --> KV
```

## Features

- Marketplace: home, categories, search with filters, product pages with tiered pricing, suppliers, compare, RFQ, cart grouped by supplier, simulated Trade Assurance escrow checkout, orders, wishlist, reviews, chat (WebSocket Durable Object).
- Seller center: onboarding, product CRUD with R2 image upload, store branding, orders, RFQ quotes, analytics, public store link + QR.
- Public vendor stores at `/<slug>` (home, products, profile, custom service, contact, reviews). Reserved slugs are blocked.
- AI Mode (`/ai`): describe a sourcing need in plain text, get a structured requirement summary, matching products (Vectorize semantic search, keyword fallback) and a prefilled "Post as RFQ" button. AI product-description writer for sellers.
- Admin console (`/admin`): KPI dashboard, vendor verification and suspension, product moderation, orders, category tree CRUD, audit log.
- Platform: queue consumer (notifications, sold counts, search indexing, RFQ matching), nightly cron (ratings, cache, cleanup), rate limiting, CSP/security headers, CSRF protection.

AI features degrade gracefully: with no AI/Vectorize binding (or in local dev) they fall back to heuristics and keyword search.

## Local development

```bash
npm ci
npm run db:migrate:local      # applies migrations/*.sql to local D1 (.wrangler/state)
npm run db:seed:local         # categories, ~8 vendors, ~80 products + images
npm run dev                   # http://localhost:8787
npm run typecheck
npm test                      # smoke test; BASE_URL=http://localhost:8787 by default
```

Promote a user to admin locally:

```bash
npx wrangler d1 execute bluxury-db --local --persist-to .wrangler/state --command "UPDATE users SET role='admin' WHERE username='<you>'"
```

## Seeding

`scripts/seed.mjs` fills the local database and R2 with demo data. Run `npm run db:migrate:local` first.

## Deploy

One command (needs `npx wrangler login`, or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`):

```powershell
pwsh scripts/deploy.ps1      # Windows
bash scripts/deploy.sh       # macOS / Linux
```

This runs `scripts/provision.mjs` (creates D1 `bluxury-db`, R2 `bluxury-media`, KV `bluxury-kv`, Queue `bluxury-events` if missing and patches the real ids into `wrangler.jsonc`), applies remote migrations and deploys. It is idempotent.

Optional semantic search index:

```bash
npx wrangler vectorize create bluxury-products --dimensions=768 --metric=cosine
# then add to wrangler.jsonc:  "vectorize": [{ "binding": "VECTORS", "index_name": "bluxury-products" }]
```

CI/CD: `.github/workflows/deploy.yml` typechecks on every push/PR and deploys on push to `main`.

`node scripts/rename-check.mjs [--deploy]` guards against third-party brand strings and unprovisioned placeholder ids.

## Environment and secrets

| Name | Where | Purpose |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | GitHub secret | Deploy token (Workers, D1, R2, KV, Queues edit) |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub secret | Target account |
| `SITE_URL` | GitHub variable (optional) | Enables post-deploy smoke test |
| `TURNSTILE_SECRET` | `wrangler secret put` | Optional bot protection |
| `SITE_NAME`, `ENVIRONMENT` | `vars` in wrangler.jsonc | Display name / environment |

## API (JSON)

`GET /api/search?q=&mode=ai|keyword`, `GET /api/categories`, `GET /api/products/:id`, `POST /api/track`, `POST /api/ai/describe` (seller + CSRF header `x-csrf-token`), `GET /api/health/deep`. All are rate limited per IP via KV.

## Vendor onboarding walkthrough

1. Open `/signup?as=seller`, enter company name, email, username and password. A unique store slug is derived from the company name (reserved words such as `admin` or `api` are never used).
2. You are signed in and land on `/seller`, which shows your store link `https://<host>/<slug>` with copy/share and QR.
3. Add logo, banner and products (photos are stored in R2) from the seller center.
4. Share the link: anonymous visitors see only your catalog, profile, reviews and contact page.
5. An admin can mark your store Verified from `/admin/vendors`.

## Testing

```bash
BASE_URL=http://localhost:8787 npm test
```

The smoke test exercises home, search, product page, seller signup/login/store link, public store isolation, reserved slugs, buyer cart to order, security headers and 404 handling; it exits non-zero on any failure.
