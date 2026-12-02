# Routes and API reference

Access levels: **public**, **user** (any signed-in account), **buyer**, **vendor** (seller), **admin** (staff admin, status active), **super** (main admin only).
Every state-changing request (`POST`) requires a valid CSRF token (`_csrf` field or `X-CSRF-Token` header) when signed in, and a same-origin `Origin`.

## Page map by area

| Area | Paths | Access |
|---|---|---|
| Marketplace | `/`, `/categories`, `/c/:slug`, `/search`, `/p/:id/:slug?`, `/suppliers`, `/compare`, `/help`, `/dropshipping`, `/verified`, `/ai` | public |
| Auth | `/login`, `/signup` (`?as=seller`), `/logout`, `/admin/register` | public |
| Buyer | `/cart`, `/checkout`, `/orders`, `/orders/:id`, `/wishlist`, `/messages`, `/messages/:id`, `/rfq`, `/rfq/new`, `/rfq/:id`, `/account` | signed-in |
| Seller center | `/seller`, `/seller/onboarding`, `/seller/products`, `/seller/products/new`, `/seller/products/:id/edit`, `/seller/orders`, `/seller/rfq`, `/seller/inquiries`, `/seller/store`, `/seller/analytics` | vendor |
| Public vendor store | `/:slug`, `/:slug/products`, `/:slug/products/:categorySlug`, `/:slug/profile`, `/:slug/custom`, `/:slug/contact`, `/:slug/reviews` | public (approved stores only) |
| Staff admin | `/admin`, `/admin/vendors`, `/admin/products`, `/admin/orders`, `/admin/categories`, `/admin/audit` | admin |
| Main admin | `/admin/main`, `/admin/main/businesses[/:id]`, `/admin/main/admins[/new]`, `/admin/main/users`, `/admin/main/credentials`, `/admin/main/audit` | super |
| Apps / PWA | `/apps`, `/manifest/{shopper,seller,admin}.webmanifest`, `/sw.js`, `/offline` | public |
| Media | `/media/*`, `/img/*`, `POST /api/upload` (vendor/admin) | public / vendor |
| Realtime | `GET /ws/chat/:conversationId` (WebSocket) | buyer or owning vendor |
| Health | `/health`, `/api/health/deep` | public |

Reserved first-path-segments (can never be a company slug) are listed in `src/lib/reserved.ts`.

## Main-admin actions on a business

`POST /admin/main/businesses/:id/{approve|reject|suspend|reinstate|remove}`
* `reject` needs a `note`; `remove` needs `confirm=<slug>` (typed confirmation) and works for **any** status, including approved. It deletes the business, products, orders, quotes, conversations, reviews, the owner account and the R2 images, revokes the owner's sessions and writes an audit row.

## Endpoint inventory (generated from `src/routes/*.ts`)

Regenerate with the snippet in `docs/DEPLOYMENT.md#regenerating-this-file`.

### `src/routes/admin-main.ts` (12)

| Method | Path |
|---|---|
| GET | `/admin/main` |
| GET | `/admin/main/businesses` |
| GET | `/admin/main/businesses/:id` |
| POST | `/admin/main/businesses/:id/:action` |
| GET | `/admin/main/admins` |
| GET | `/admin/main/admins/new` |
| POST | `/admin/main/admins/new` |
| POST | `/admin/main/admins/:id/:action` |
| GET | `/admin/main/users` |
| POST | `/admin/main/users/:id/:action` |
| GET | `/admin/main/audit` |
| GET | `/admin/main/credentials` |

### `src/routes/admin.ts` (12)

| Method | Path |
|---|---|
| GET | `/admin` |
| GET | `/admin/audit` |
| GET | `/admin/vendors` |
| POST | `/admin/vendors/:id/verify` |
| POST | `/admin/vendors/:id/suspend` |
| GET | `/admin/products` |
| POST | `/admin/products/:id/${verb}` |
| GET | `/admin/orders` |
| GET | `/admin/categories` |
| POST | `/admin/categories` |
| POST | `/admin/categories/:id/update` |
| POST | `/admin/categories/:id/delete` |

### `src/routes/api.ts` (8)

| Method | Path |
|---|---|
| GET | `/api/search` |
| POST | `/api/ai/describe` |
| GET | `/api/categories` |
| GET | `/api/products/:id` |
| POST | `/api/track` |
| GET | `/api/health/deep` |
| ALL | `/api/*` |
| GET | `/ai` |

### `src/routes/auth.ts` (9)

| Method | Path |
|---|---|
| GET | `/api/auth/check-slug` |
| GET | `/login` |
| POST | `/login` |
| GET | `/signup` |
| POST | `/signup` |
| GET | `/admin/register` |
| POST | `/admin/register` |
| GET | `/logout` |
| POST | `/logout` |

### `src/routes/buyer.ts` (35)

| Method | Path |
|---|---|
| GET | `/cart` |
| GET | `/api/cart/count` |
| POST | `/api/cart/merge` |
| POST | `/cart/add` |
| POST | `/cart/update` |
| POST | `/cart/remove` |
| POST | `/cart/clear` |
| GET | `/checkout` |
| POST | `/checkout` |
| GET | `/orders` |
| GET | `/orders/:id{[0-9]+}` |
| POST | `/orders/:id{[0-9]+}/confirm` |
| POST | `/orders/:id{[0-9]+}/refund` |
| POST | `/reviews` |
| GET | `/wishlist` |
| POST | `/wishlist/toggle` |
| GET | `/messages/start` |
| POST | `/messages/start` |
| GET | `/messages` |
| GET | `/messages/:id{[0-9]+}` |
| POST | `/messages/:id{[0-9]+}/send` |
| GET | `/ws/chat/:id{[0-9]+}` |
| GET | `/rfq` |
| GET | `/rfq/new` |
| POST | `/rfq/new` |
| GET | `/rfq/:id{[0-9]+}` |
| POST | `/rfq/:id{[0-9]+}/quotes/:qid{[0-9]+}/accept` |
| POST | `/rfq/:id{[0-9]+}/quotes/:qid{[0-9]+}/reject` |
| GET | `/account` |
| POST | `/account/profile` |
| POST | `/account/password` |
| POST | `/account/address` |
| POST | `/account/address/:id{[0-9]+}/default` |
| POST | `/account/address/:id{[0-9]+}/delete` |
| POST | `/account/notifications/read` |

### `src/routes/market.ts` (14)

| Method | Path |
|---|---|
| GET | `/` |
| GET | `/categories` |
| GET | `/search` |
| GET | `/c/:slug` |
| GET | `/suppliers` |
| GET | `/p/:id/:slug?` |
| GET | `/compare` |
| GET | `/api/suggest` |
| GET | `/suggest.json` |
| GET | `/api/menu` |
| GET | `/menu.json` |
| GET | `/help` |
| GET | `/dropshipping` |
| GET | `/verified` |

### `src/routes/media.ts` (3)

| Method | Path |
|---|---|
| GET | `/media/*` |
| GET | `/img/*` |
| POST | `/api/upload` |

### `src/routes/pwa.ts` (4)

| Method | Path |
|---|---|
| GET | `/manifest/${key}.webmanifest` |
| GET | `/sw.js` |
| GET | `/offline` |
| GET | `/apps` |

### `src/routes/seller.ts` (21)

| Method | Path |
|---|---|
| GET | `/seller` |
| GET | `/seller/products` |
| POST | `/seller/products/bulk` |
| POST | `/seller/products/:id/archive` |
| GET | `/seller/products/new` |
| POST | `/seller/products/new` |
| GET | `/seller/products/:id/edit` |
| POST | `/seller/products/:id/edit` |
| GET | `/seller/orders` |
| POST | `/seller/orders/:id/status` |
| GET | `/seller/rfq` |
| POST | `/seller/rfq/:id/quote` |
| GET | `/seller/inquiries` |
| GET | `/seller/store` |
| POST | `/seller/store` |
| GET | `/seller/onboarding` |
| POST | `/seller/onboarding/1` |
| POST | `/seller/onboarding/2` |
| POST | `/seller/onboarding/3` |
| POST | `/seller/resubmit` |
| GET | `/seller/analytics` |

### `src/routes/store.ts` (7)

| Method | Path |
|---|---|
| GET | `/:slug` |
| GET | `/:slug/products` |
| GET | `/:slug/products/:categorySlug` |
| GET | `/:slug/profile` |
| GET | `/:slug/contact` |
| GET | `/:slug/custom` |
| GET | `/:slug/reviews` |
