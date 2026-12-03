# B Luxury: Multi-vendor Marketplace on Cloudflare

An Alibaba-style B2B/B2C marketplace with a luxury emerald-and-gold look. Anyone can open a business account and get a branded storefront at `https://<host>/<company-slug>`. Every store can also be installed as **its own app**, with the vendor's logo and only that vendor's products. The platform owner approves businesses from a main-admin console.

Everything runs on Cloudflare (Workers, D1, R2, KV, Durable Objects, Queues, Workers AI, Analytics Engine, Cron, Images). The marketplace itself installs as three apps: Shopper, Seller and Admin.

| | Address |
|---|---|
| Marketplace (B Luxury) | https://bluxury-ecommerce-website.hasya7893828468.workers.dev |
| Vendor-app address | https://bluxury-apps.hasya7893828468.workers.dev/&lt;slug&gt;/ |

**Full guide (PDF):** [docs/B-Luxury-Project-Guide.pdf](docs/B-Luxury-Project-Guide.pdf) explains how the project works, its architecture, how the code is organised and how each part is built.

---

## 1. Start it on your computer

### Requirements
- **Node.js 20 or newer** (tested on 24) and npm
- A free **Cloudflare account** (only needed to deploy; local development runs offline)
- Windows PowerShell, macOS or Linux terminal

### Steps

```powershell
# 1. Get the code
git clone https://github.com/hasyaramprakash7/B-Luxury-ecommerce-Alibaba-designed-website.git
cd B-Luxury-ecommerce-Alibaba-designed-website

# 2. Install packages
npm install

# 3. Create the local database and load demo data (vendors, products, images)
npm run db:migrate:local
npm run db:seed:local

# 4. Create your main admin account (choose your own username and a long password)
$env:SUPERADMIN_USERNAME="<username>"; $env:SUPERADMIN_PASSWORD="<long password>"
node scripts/create-superadmin.mjs

# 5. Run the site
npm run dev            # opens on http://localhost:8787
```

On macOS/Linux, write step 4 as `SUPERADMIN_USERNAME=<username> SUPERADMIN_PASSWORD=<password> node scripts/create-superadmin.mjs`.

### Check that it works

```powershell
npm run typecheck                         # TypeScript check
$env:BASE_URL="http://localhost:8787"; npm test   # 14 end-to-end smoke checks
```

Then open http://localhost:8787:
- **Shop** as a guest, or sign up as a buyer.
- **Sell**: sign up as a business. The new store stays hidden until the main admin approves it.
- **Approve**: sign in as the main admin and open *Admin → Businesses*.
- **Vendor store**: open `http://localhost:8787/<slug>/`, for example `/skyline-watches/`.

---

## 2. Deploy to Cloudflare

```powershell
npx wrangler login
node scripts/provision.mjs                              # first time only: creates D1, KV, Queue, R2 and writes their ids into wrangler.jsonc
npx wrangler d1 migrations apply bluxury-db --remote
node scripts/vapid-keys.mjs --remote                    # first time only: Web Push keys as Worker secrets (alerts when the app is closed)
npx wrangler deploy                                     # main Worker
cd apps-worker; npx wrangler deploy; cd ..              # vendor-app address (second Worker)
$env:SUPERADMIN_USERNAME="<username>"; $env:SUPERADMIN_PASSWORD="<long password>"
node scripts/create-superadmin.mjs --remote
```

Optional demo data on the live site: `node scripts/seed.mjs --remote`. It **wipes** marketplace tables, so run it only on an empty deployment.

If your Worker has a different address, change `MAIN` in [apps-worker/index.js](apps-worker/index.js). Also change the `bluxury-ecommerce-website.` → `bluxury-apps.` host swap in [public/js/pwa.js](public/js/pwa.js) and [src/views/layout.ts](src/views/layout.ts).

**CI/CD:** [.github/workflows/deploy.yml](.github/workflows/deploy.yml) type-checks and deploys on every push to `main`. It needs two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

More detail: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 3. What is inside

- **Marketplace:** home with an admin-editable banner, 20 categories, search with filters (MOQ, verified, rating, price, country…), tiered prices, compare, supplier directory, AI search, RFQ (request for quotation).
- **Buyers:** luxury sign-in/sign-up, cart grouped by supplier with a live badge count, checkout with simulated escrow, orders and a timeline, wishlist, reviews, live chat with suppliers (WebSocket), addresses, notifications.
- **Sellers:** storefront `/<slug>/` with home, categories, products, profile, custom orders, contact and reviews. The Seller center covers products (multi-image upload), tier prices, variants, orders, RFQ quotes, inquiries, branding (logo, colour, home banner), analytics, QR code, and the *My app* page with an Android package kit.
- **Vendor apps:** every store installs as its own app. Each one has the vendor's own logo, name, menu, search, bottom tabs (Home, Categories, Messages, Cart, Account) and an update button, and shows nothing from other vendors. Details are in the PDF and [docs/PWA-APPS.md](docs/PWA-APPS.md).
- **Search:** results as you type (about 90 ms after the last key, cached, older requests cancelled), matching words highlighted with price and photo; inside a vendor app only that store's products. Words are matched separately (plurals folded), so a search finds products with all words first, then any word, then close spellings ("wacth", "lether bag", "smrt watch") instead of showing nothing ([src/lib/search.ts](src/lib/search.ts)).
- **Vendor colours:** in a vendor app, the top bar, search button, Add to cart, prices, chips and accents all use the vendor's chosen colour (light and dark mode).
- **Live and real-time:** live notifications for messages, orders, quotes and approvals (toast, system notification, unread count, self-refreshing orders and messages pages), Web Push alerts on phones and computers even when the app is closed ("Turn on alerts" on the account page, "Order alerts" on the seller dashboard), instant chat with typing and online indicators, pull-to-refresh on the home pages.
- **Storage stays clean:** deleting or replacing a product photo, logo or banner also deletes the file from Cloudflare R2, and a nightly job removes uploads that were never saved.
- **Approvals:** new businesses and staff admins stay hidden or blocked until the main admin approves them. The main admin can also reject, suspend, reinstate or delete businesses.
- **Apps:** Shopper, Seller and Admin progressive web apps, plus one app per vendor. The B Luxury app shows one update button; each vendor app shows its own.

## 4. Tech stack

TypeScript · Hono on Cloudflare Workers · D1 (SQLite) · R2 · KV · Durable Objects · Queues · Workers AI · Analytics Engine · Cron Triggers · Images · server-rendered HTML with small vanilla JS (no framework, no CDN) · PWA (manifest and service worker).

## 5. Documentation

| Document | Contents |
|---|---|
| [docs/B-Luxury-Project-Guide.pdf](docs/B-Luxury-Project-Guide.pdf) | The complete guide: how it works, architecture, code, every feature |
| [docs/B-Luxury-Project-Complete.txt](docs/B-Luxury-Project-Complete.txt) | Everything in one plain-text file: the guide, what shoppers, vendors and admins see, how each app is installed, file-by-file code map, every route |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System diagram, request lifecycle, Cloudflare services, folder structure |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables, relationships, money and ID conventions, migrations |
| [docs/ROUTES.md](docs/ROUTES.md) | Every page and API endpoint with its access rules |
| [docs/USER-GUIDES.md](docs/USER-GUIDES.md) | Step-by-step flows for buyers, sellers, admins and the main admin |
| [docs/SECURITY.md](docs/SECURITY.md) | Auth, sessions, CSRF, passwords, approvals, headers |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local dev, seeding, provisioning, secrets, deploy, rollback |
| [docs/PWA-APPS.md](docs/PWA-APPS.md) | Marketplace apps and vendor apps, install and update flow |
| [DESIGN-V2.md](DESIGN-V2.md) | Brand palette, icon system, responsive rules |
| [PLAN.md](PLAN.md) | Original research and first architecture plan |

Logins and keys are **not** in this repository. They stay in git-ignored files on the owner's machine (`docs/*.local.md`, `.env.passwords`, `.dev.vars`).
