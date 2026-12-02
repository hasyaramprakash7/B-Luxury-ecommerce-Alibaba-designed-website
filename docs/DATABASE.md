# Database (Cloudflare D1 / SQLite)

Database `bluxury-db`, binding `DB`. Schema lives in `migrations/`; apply with `wrangler d1 migrations apply bluxury-db --local|--remote`. Money = integer US cents.

## Migrations

| File | Adds |
|---|---|
| `0001_init.sql` | all core tables below |
| `0002_admin.sql` | `audit_log`, `event_dedupe` |
| `0003_approvals.sql` | vendor approval columns, user `status` / `is_super` / login metadata, indexes. Existing vendors are set to `approved` |

## Entity relationships

```mermaid
erDiagram
  users ||--o| vendors : "owns (role=vendor)"
  users ||--o{ addresses : has
  users ||--o{ orders : places
  users ||--o{ rfqs : posts
  users ||--o{ wishlist : saves
  users ||--o{ notifications : receives
  vendors ||--o{ products : sells
  vendors ||--o{ orders : receives
  vendors ||--o{ rfq_quotes : quotes
  vendors ||--o{ conversations : "chat with buyers"
  categories ||--o{ products : classifies
  categories ||--o{ categories : parent
  products ||--o{ product_images : has
  products ||--o{ price_tiers : has
  products ||--o{ product_variants : has
  products ||--o{ reviews : gets
  orders ||--o{ order_items : contains
  orders ||--o{ order_events : timeline
  rfqs ||--o{ rfq_quotes : receives
  conversations ||--o{ messages : holds
```

## Tables

| Table | Key columns / notes |
|---|---|
| `users` | `email` (unique), `username` (unique), `password_hash` + `salt` (PBKDF2-SHA256), `role` buyer\|vendor\|admin, `status` active\|pending\|rejected\|suspended, `is_super` (main admin = role admin + is_super 1), `last_login_at`, `signup_ip` |
| `vendors` | `slug` (unique, public URL), `company_name`, profile fields, `logo_key`/`banner_key` (R2), `verified`, `trade_assurance`, ratings, `theme_color`, `status` active\|suspended, **`approval_status`** pending\|approved\|rejected, `approval_note`, `approved_at/by` |
| `categories` | tree via `parent_id`; 20 top-level + sub-categories; icons are derived from the slug in code |
| `products` | `vendor_id`, `category_id`, `title`, `base_price` (lowest tier), `old_price`, `moq`, `unit`, `stock`, `lead_time_days`, `customizable`, `instant_order`, `sold_count`, `rating`, `status` active\|draft\|archived, `specs` (JSON) |
| `product_images` | `r2_key`, `sort` (first = cover) |
| `price_tiers` | `min_qty`, `max_qty` (NULL = open ended), `price` per unit |
| `product_variants` | `name` (e.g. Color) + `options` (JSON array) |
| `addresses` | buyer shipping addresses |
| `orders` | `buyer_id`, `vendor_id`, `status` pending→paid→processing→shipped→delivered→completed (or cancelled/refunded), `payment_status` unpaid\|escrow\|released\|refunded, totals, `shipping_address` (JSON), `tracking_no` |
| `order_items` / `order_events` | line items (title/price snapshot) and status timeline |
| `rfqs` / `rfq_quotes` | buyer requests and one quote per vendor (unique `rfq_id, vendor_id`) |
| `conversations` / `messages` | buyer↔vendor chat; unique per (buyer, vendor, product) |
| `wishlist`, `reviews` | wishlist pair; one review per user per product (verified purchase) |
| `notifications` | in-app notifications (`kind`, `body`, `link`, `read`) |
| `page_views` | store/product views for seller analytics (trimmed after 90 days) |
| `audit_log` | admin actions: actor, action, target, detail, time |
| `event_dedupe` | idempotency keys for the queue consumer |

## Conventions

* Foreign keys are enforced (`PRAGMA foreign_keys = ON`). Deleting a vendor cascades to its products, images, tiers and variants; the main-admin "remove business" action also deletes the owner's orders, quotes, conversations, reviews and R2 media explicitly.
* All user input is bound with prepared statements; `LIKE` searches escape `%`/`_`.
* Public queries must include the visibility rule (`PRODUCT_VISIBLE` in `src/views/ui.ts`).
