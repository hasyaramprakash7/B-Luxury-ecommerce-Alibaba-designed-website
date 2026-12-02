# One-shot provision + migrate + deploy. Requires: `npx wrangler login` (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Step($msg, [scriptblock]$cmd) {
  Write-Host "==> $msg" -ForegroundColor Cyan
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "Step failed: $msg" }
}

Step 'Installing dependencies' { npm ci }
Step 'Provisioning D1 / R2 / KV / Queue and patching wrangler.jsonc' { node scripts/provision.mjs }
Step 'Typecheck' { npm run typecheck }
Step 'Applying remote D1 migrations' { npx wrangler d1 migrations apply bluxury-db --remote }
Step 'Deploying Worker' { npx wrangler deploy }
Write-Host 'Done. Optional secrets: npx wrangler secret put TURNSTILE_SECRET' -ForegroundColor Green
