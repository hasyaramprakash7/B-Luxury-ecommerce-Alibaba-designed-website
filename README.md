# B Luxury — Multi-vendor Marketplace on Cloudflare

An Alibaba-style, luxury-feel B2B/B2C marketplace. Anyone can open a business account and instantly get a branded storefront at `https://<host>/<company-slug>`; the platform owner approves businesses from a main-admin console. Runs entirely on Cloudflare (Workers, D1, R2, KV, Durable Objects, Queues, Workers AI, Analytics Engine, Cron) and installs as three phone/desktop apps (Shopper, Seller, Admin).

**Live:** https://bluxury-ecommerce-website.hasya7893828468.workers.dev

## Documentation

| Doc | What is in it |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System diagram, request lifecycle, every Cloudflare service and why, module map, folder structure |
| [docs/DATABASE.md](docs/DATABASE.md) | All tables, relationships, money/ID conventions, migrations |
| [docs/ROUTES.md](docs/ROUTES.md) | Every page and API endpoint (generated from the source) with access rules |
| [docs/USER-GUIDES.md](docs/USER-GUIDES.md) | Step-by-step flows for buyers, sellers, staff admins and the main admin |
| [docs/SECURITY.md](docs/SECURITY.md) | Auth, sessions, CSRF, passwords, approvals, headers, what to harden next |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local dev, seeding, provisioning, secrets, deploy, CI/CD, custom domain, rollback |
| [docs/PWA-APPS.md](docs/PWA-APPS.md) | The three installable apps, manifests, service worker, install flow |
| [DESIGN-V2.md](DESIGN-V2.md) | Brand palette (sampled from the logo), icon system, responsive rules |
| [PLAN.md](PLAN.md) | Original research on Alibaba's flows and the first architecture plan |

Account logins and keys are **not** in the repo. They live in `docs/CREDENTIALS.local.md` (git-ignored, on the owner's machine) and, for demo accounts, on the main admin's *Demo logins* page.

## Features at a glance

- **Marketplace:** home, 20 categories with line icons, search with filters (Trade Assurance, MOQ, verified, rating, price, country, years…), tiered pricing, compare, suppliers directory, AI-mode search, RFQ (request for quotation).
- **Buyers:** cart per supplier (Durable Object), checkout with simulated Trade-Assurance escrow, orders + timeline, wishlist, reviews, live chat with suppliers (WebSocket), addresses, notifications.
- **Sellers:** own storefront `/<slug>` (home, products, profile, custom service, contact, reviews), seller center (products with multi-image upload to R2, tier prices, variants, orders, RFQ quotes, inquiries, store branding, analytics, QR + share store link).
- **Approvals:** new businesses and staff admins stay hidden/blocked until the **main admin** approves them. Main admin can reject, suspend, reinstate or permanently delete any business (including approved ones).
- **Apps:** Shopper, Seller and Admin progressive web apps with an `/apps` download page and install buttons everywhere.
- **Design:** emerald + gold luxury theme from the B Luxury logo on a white background, light/dark switch, fully responsive.

## Quick start (local)

```powershell
npm install
npm run db:seed:local          # migrations + demo data + images into local D1/R2
SUPERADMIN_USERNAME=<name> SUPERADMIN_PASSWORD=<password> node scripts/create-superadmin.mjs
npm run dev                    # http://localhost:8787
npm test                       # smoke tests (BASE_URL=http://localhost:8787)
```

## Tech stack

TypeScript · Hono on Cloudflare Workers · D1 (SQLite) · R2 · KV · Durable Objects (SQLite-backed) · Queues · Workers AI · Analytics Engine · Cron Triggers · server-rendered HTML + small vanilla JS (no framework, no CDN) · PWA (manifest + service worker).

## Repository layout

See [docs/ARCHITECTURE.md#folder-structure](docs/ARCHITECTURE.md#folder-structure).
