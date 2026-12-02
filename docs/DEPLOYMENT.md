# Development, deployment and operations

## Prerequisites
Node 20+ (tested on 24), npm, a Cloudflare account, `npx wrangler login`.

## Local development
```powershell
npm install
npm run db:migrate:local               # apply migrations to local D1 (.wrangler/state)
npm run db:seed:local                  # demo data + generated images (wipes local marketplace data)
node scripts/real-images.mjs           # optional: real stock photos (downloads from Pexels, free licence)
$env:SUPERADMIN_USERNAME="<name>"; $env:SUPERADMIN_PASSWORD="<long password>"
node scripts/create-superadmin.mjs     # create the main admin locally
npm run dev                            # wrangler dev --local on http://localhost:8787
npm run typecheck
BASE_URL=http://localhost:8787 npm test
```
Local state is stored under `.wrangler/state` (git-ignored). The local D1 file is keyed by `database_id`; if you change it, re-seed.

## Cloud resources (this deployment)
| Resource | Name | Notes |
|---|---|---|
| Worker | `bluxury-ecommerce-website` | https://bluxury-ecommerce-website.hasya7893828468.workers.dev |
| D1 | `bluxury-db` | id in `wrangler.jsonc` |
| R2 | `bluxury-media` | all images |
| KV | `bluxury-kv` | sessions, rate limits, cache |
| Queue | `bluxury-events` | producer + consumer in the same Worker |
| Durable Objects | `CartDO`, `ChatRoomDO`, `InventoryDO` | SQLite-backed (migration tag `v1`) |
| Analytics Engine | `bluxury_events` | |
| Cron | `0 3 * * *` | nightly maintenance |

## First-time provisioning (new account)
```powershell
node scripts/provision.mjs             # creates D1, KV, Queue (and R2), patches wrangler.jsonc
npx wrangler d1 migrations apply bluxury-db --remote
npx wrangler deploy
node scripts/seed.mjs --remote         # OPTIONAL demo data (wipes marketplace tables!)
$env:SUPERADMIN_USERNAME="<name>"; $env:SUPERADMIN_PASSWORD="<long password>"
node scripts/create-superadmin.mjs --remote
```
`scripts/deploy.ps1` / `deploy.sh` run the provisioning + migrate + deploy sequence.

## Web Push keys (alerts when the app is closed)
```powershell
node scripts/vapid-keys.mjs --remote   # once; sets VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY secrets, never prints the private key
node scripts/vapid-keys.mjs --dev      # local development: writes them to .dev.vars (git-ignored)
```
Optional `VAPID_SUBJECT` (a `mailto:` or https URL) defaults to the site address. Changing the keys makes every device turn alerts on again.

## Secrets (optional)
```powershell
npx wrangler secret put DEMO_PASSWORD          # shown on /admin/main/credentials (demo accounts only)
npx wrangler secret put DEMO_ADMIN_PASSWORD
npx wrangler secret put TURNSTILE_SECRET       # only if you add Turnstile
```

## Updating the live site
1. `npm run typecheck && BASE_URL=http://localhost:8787 npm test`
2. If you added a migration: `npx wrangler d1 migrations apply bluxury-db --remote` **before** deploying code that needs it (migrations are additive so old code keeps working).
3. `npx wrangler deploy`
4. Smoke-test the live URL: `BASE_URL=https://… npm test` (it creates throw-away `@example.com` accounts — delete them afterwards).

**Rollback:** `npx wrangler rollback` (Worker code). Data migrations are forward-only; take a D1 export first: `npx wrangler d1 export bluxury-db --remote --output backup.sql`.

## CI/CD
`.github/workflows/deploy.yml` runs typecheck and `wrangler deploy` on push to `main`. Add repository secrets `CLOUDFLARE_API_TOKEN` (Workers, D1, KV, R2, Queues edit) and `CLOUDFLARE_ACCOUNT_ID`.

## Custom domain
Cloudflare dashboard → Workers & Pages → `bluxury-ecommerce-website` → Settings → Domains & Routes → add your domain (zone must be on Cloudflare). Vendor links then read `https://yourdomain.com/<slug>`.

## Operations cheatsheet
```powershell
npx wrangler tail                                   # live logs
npx wrangler d1 execute bluxury-db --remote --command "SELECT count(*) FROM vendors"
npx wrangler r2 object get bluxury-media/vendors/1/logo.svg --remote
```
* **Create/replace the main admin:** `create-superadmin.mjs` (idempotent upsert by username).
* **Clean test data:** delete `users` with `@example.com` emails (orders/addresses first).
* **Vectorize (optional semantic search):** `npx wrangler vectorize create bluxury-products --dimensions=768 --metric=cosine`, then add `"vectorize": [{ "binding": "VECTORS", "index_name": "bluxury-products" }]` to `wrangler.jsonc`.

## Regenerating `docs/ROUTES.md`
Routes are listed from `app.get|post|all('<path>')` calls in `src/routes/*.ts`; re-run the small generator from the project history (or grep for `app.get(`/`app.post(`) after adding routes.
