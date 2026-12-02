# Installable apps (PWA)

B Luxury ships as **three marketplace apps** plus **one app per vendor**. The main Worker serves all of them. A small second Worker (`apps-worker/`) gives vendor apps their own address.

## Marketplace apps

| App | Audience | Manifest | Scope / start |
|---|---|---|---|
| B Luxury (Shopper) | buyers | `/manifest/shopper.webmanifest` | `/` → `/?source=pwa` |
| B Luxury Seller | businesses | `/manifest/seller.webmanifest` | `/seller` → `/seller?source=pwa` |
| B Luxury Admin | admins | `/manifest/admin.webmanifest` | `/admin` → `/admin?source=pwa` |

Install buttons appear in the header ("Get the app"), the footer, the home banner, the seller and admin sidebars, and on `/apps`.

## Vendor apps

Every approved store `/<slug>/` is its own installable app:

| Part | Where |
|---|---|
| Manifest | `/<slug>/manifest.webmanifest`: id `/<slug>/?app=store`, scope `/<slug>/`, start `/<slug>/?source=pwa`, `display: standalone` |
| Icons | `/<slug>/icons/192.png` and `512.png`: the vendor logo resized by the Images binding, or a generated letter icon (`src/lib/lettericon.ts`) |
| Chrome | `storeBar` / `storeFooter` in `src/views/layout.ts`: logo and name, store search, cart, menu, bottom tabs Home · Categories · Messages · Cart · Account |
| Shared pages | cart, checkout, orders, messages, account, login and so on run inside the app at `/<slug>/x/...` (`src/routes/store.ts` proxy plus `src/lib/storeskin.ts`), filtered to this vendor |
| Home banner | the vendor sets it in Seller center → My store. The B Luxury home banner is set by the main admin in Admin → Homepage banner |

### Install flow (`public/js/pwa.js → install()`)
1. If Chrome has offered the install (`beforeinstallprompt`), one tap installs the app directly.
2. In a normal browser tab, the button waits up to about 2 seconds for Chrome's offer.
3. If Chrome still doesn't offer the install, the store opens on the vendor-app address `bluxury-apps…/<slug>/?install=1`, where Chrome always offers it. This happens inside the installed B Luxury app, or when the B Luxury app already covers the address. Inside the B Luxury app, a new-window link opens real Chrome (tested on Android).
4. iPhone has no install prompt, so a short guide shows Share → Add to Home Screen.

### Vendor-app address (`apps-worker/`)
- Forwards every request to the main Worker through a service binding, so the data, logins and pages are the same.
- Marketplace pages are never shown there: `/cart`, `/search`, `/login`, `/p/<id>` and so on are mapped into the vendor's own pages, based on which store the visitor came from.
- **Shared store links use this address.** The link, QR code, Share, WhatsApp and Email buttons in the Seller dashboard, and the *My app* page, give `bluxury-apps…/<slug>/`. A friend who has the B Luxury app installed therefore opens it in Chrome, not inside the B Luxury app, and can install the store's own app from there. Stores still awaiting approval keep the main address so the owner can preview them while signed in.
- Deploy it with `cd apps-worker && npx wrangler deploy`.

### Cart rules
- **B Luxury app and website:** one cart with all vendors.
- **Vendor app:** the cart icon, badge and Cart tab show only that vendor's lines (`?shop=<slug>`, html class `vendor-app` / `vendor-scope`).

## Updates without reinstalling
- `/sw.js` gets the deploy's version id appended (the `version_metadata` binding), so every deploy produces a new service worker.
- The new worker waits (no `skipWaiting`). Inside an installed app the page shows **New version available → Update**. Tapping it activates the worker and reloads.
- **Inside the B Luxury app** only one update button shows, for B Luxury: stores browsed there use the main worker, and stray per-store workers are removed.
- **Inside a vendor app** the vendor's own update button shows.
- **In a normal browser tab** updates apply quietly, with no button.

## Service worker strategies
Precache `/offline` and core CSS/JS/icons. Public HTML is **network-first** with an offline fallback. CSS/JS/icons use **stale-while-revalidate**, and `/media/*` is **cache-first** (LRU, 120 entries). Non-GET requests, `/api/*`, `/ws/*` and private pages are never cached.

## Play Store (optional)
Seller center → **My app** has the store link, a QR code, a PWABuilder link and a downloadable `twa-manifest.json` for Bubblewrap. Building and signing the `.aab` takes a Google Play developer account.
