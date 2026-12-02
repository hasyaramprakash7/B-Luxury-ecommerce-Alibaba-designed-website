# User guides

## Buyer
1. **Browse / search** from the home page or the search bar (Products | Suppliers, AI mode). Filter by Trade Assurance, MOQ, verified supplier, rating, price, country. Tick *Compare* on up to 4 products.
2. **Product page**: pick variants, enter a quantity — the unit price updates through the price tiers. *Add to cart*, *Chat now*, *Send inquiry*, heart to wishlist.
3. **Sign up** (`/signup`) to check out. The cart is grouped by supplier; each supplier is a separate order.
4. **Checkout** (`/checkout?vendor=ID`): address, shipping method (standard / express / sea freight), pay into **simulated escrow**.
5. **Orders** (`/orders`): timeline, tracking number, *Confirm receipt* (releases escrow), *Request refund*, leave a review after completion.
6. **Chat** (`/messages`): real-time conversation with a supplier. **RFQ** (`/rfq/new`): post what you need; suppliers send quotes; accept or reject.
7. **Install the Shopper app** from `/apps`.

## Seller (business)
1. **Create the business account**: `/signup?as=seller` → company name, email, username, password, country. A live preview shows your future store link.
2. You land in the **Seller center** (`/seller`). Your store link (`https://<host>/<slug>`) is at the top with Copy, Share, WhatsApp, Email and QR.
3. **Status:** until the main admin approves you, a banner says *Your business is under review* and the public cannot see your store (you can preview it). If rejected, the banner shows the reason; edit your details and press *Resubmit*.
4. **Set up**: onboarding wizard → logo and banner (`/seller/store`), company profile, certifications, accent colour.
5. **Products** (`/seller/products/new`): title, category, description, spec rows, MOQ, unit, **price tiers**, variants, sample price, stock, lead time, customisation / instant-order flags, **multiple photos** (tap or drag-drop; first photo is the cover).
6. **Orders** (`/seller/orders`): paid → processing → shipped (tracking number required) → delivered. **RFQ** (`/seller/rfq`): quote open requests. **Inquiries** (`/seller/inquiries`): chat with buyers. **Analytics**: views per day and top products.
7. **Share your link**: anyone opening `https://<host>/<slug>` sees only your catalogue and photos.
8. **Install the Seller app** from the dashboard button or `/apps`.

## Staff admin
1. Request access at `/admin/register` (email, username, password ≥ 10 characters). You cannot sign in until the main admin approves you.
2. After approval sign in at `/login` → `/admin`. You can moderate products (archive/restore), view orders, manage categories and read the audit log. Business approval and admin management are main-admin only.
3. **Install the Admin app** from the sidebar or `/apps`.

## Main admin
Sign in at `/login` with the main-admin username → `/admin/main`.

| Task | Where |
|---|---|
| See counters (pending businesses/admins, vendors, buyers, orders, GMV) | Overview |
| Approve / reject (reason required) a new business | Businesses → Pending → *Approve* or *Details → Reject* |
| Suspend / reinstate a business | Business details |
| **Delete a business (approved or not)** | Businesses list → row *Delete*, or Business details → *Remove business permanently*; type the store slug to confirm. Removes products, orders, quotes, chats, reviews, owner account and photos — cannot be undone |
| See a business's email, phone, country, created, last login, signup IP, product/order counts | Business details |
| Approve / reject / suspend / remove a staff admin | Admins |
| **Create an admin** (generated password shown once) / **reset an admin's password** (new temporary password shown once) | Admins → *+ Create admin* / *Reset password* |
| List/suspend/remove buyers | Users |
| See the shared demo logins | Demo logins |
| Review every admin action | Audit |

**About passwords:** existing user and admin passwords cannot be viewed (they are stored as one-way hashes). To give someone access, create the account or reset the password — the new temporary password is displayed to you once so you can share it.
