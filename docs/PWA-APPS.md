# Installable apps (PWA)

B Luxury ships as **three separate installable apps**, all served by the same Worker.

| App | Audience | Name | Manifest | Scope / start | Icon |
|---|---|---|---|---|---|
| Shopper | buyers | B Luxury | `/manifest/shopper.webmanifest` | `/`  → `/?source=pwa` | logo |
| Seller | businesses selling | B Luxury Seller | `/manifest/seller.webmanifest` | `/seller` → `/seller?source=pwa` | logo + gold “S” ribbon |
| Admin | platform admins | B Luxury Admin | `/manifest/admin.webmanifest` | `/admin` → `/admin?source=pwa` | darker logo + gold “A” ribbon |

## How a visitor installs
* **Download buttons** are in the header (“Get the app”), the footer badges, the home-page banner, the seller and admin sidebars, and the dedicated page **`/apps`** (three cards with *Install*, *Open web version*, *Copy link*, QR code and how-to).
* **Android / desktop Chrome & Edge:** the *Install* button triggers the browser's install prompt (`beforeinstallprompt`).
* **iPhone / iPad (Safari):** no prompt exists; the button opens instructions: *Share → Add to Home Screen*.
* Opening `/seller?install=1` or `/admin?install=1` (the query survives the login redirect) shows an “Install app” banner.
* Buttons hide automatically once the app is installed (`display-mode: standalone`).

## Service worker (`/sw.js`)
* Served by the Worker with `Service-Worker-Allowed: /` and `Cache-Control: no-cache`; registered by `public/js/pwa.js` with scope `/`, `/seller` or `/admin`.
* Strategies: precache `/offline` + core CSS/JS/icons; **network-first** for public HTML with offline fallback; **stale-while-revalidate** for CSS/JS/icons; **cache-first** for `/media/*` (max 120 entries, LRU).
* Never cached: non-GET, `/api/*`, `/ws/*`, and private areas (`/account`, `/orders`, `/cart`, `/checkout`, `/messages`, `/seller`, `/admin`, login/signup) — they show the offline page when the network is down.
* Update flow: a new worker waits, the page shows “New version available — Refresh”.

## Icons
`npm run icons` (`scripts/make-icons.mjs`, uses `sharp`) regenerates `public/icons/`: 192, 512 and maskable-512 per app, `apple-touch-180` per app, and `favicon-32` from `public/img/logo-bluxury.png`.

## Testing checklist (real Chrome/Edge)
1. Open the site → DevTools → Application → Manifest shows no errors; Service Workers shows *activated*.
2. `/apps` → *Install Shopper app* installs and opens standalone.
3. Open `/seller` while signed in as a vendor → install the Seller app; same for `/admin` as an admin.
4. Toggle offline in DevTools → public pages fall back to `/offline`.

## Notes
* The built-in Claude browser pane cannot register service workers, so registration was verified by code review and HTTP checks only — please confirm in your own Chrome.
* Distinct per-app installs rely on each app's own scope + manifest `id`. If you later want store listings, wrap the PWAs with Bubblewrap/TWA (Play Store) or PWABuilder (Microsoft Store); iOS App Store needs a native wrapper.
