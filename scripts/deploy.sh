#!/usr/bin/env bash
# One-shot provision + migrate + deploy. Requires: `npx wrangler login` (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Installing dependencies"
npm ci

echo "==> Provisioning D1 / R2 / KV / Queue and patching wrangler.jsonc"
node scripts/provision.mjs

echo "==> Typecheck"
npm run typecheck

echo "==> Applying remote D1 migrations"
npx wrangler d1 migrations apply bluxury-db --remote

echo "==> Deploying Worker"
npx wrangler deploy

echo "Done. Optional secrets: npx wrangler secret put TURNSTILE_SECRET"
