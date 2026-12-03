-- 0005: passwordless sign-in (WhatsApp, Google, LinkedIn, passkeys) and guest checkout. Additive only.
--
-- users.verified_phone: a phone number proven by an inbound WhatsApp message (E.164, "+919876543210").
--   users.phone already exists, but it is typed by hand and never verified, so it is not used for login.
-- Passwordless accounts keep the NOT NULL password columns filled with an unusable value ('!' hash),
--   which can never match a password.
-- Guest checkout: each browser that buys without an account gets one hidden 'guest' user (status 'guest',
--   it can never sign in). Its orders carry guest_token (the browser's cookie) and guest_phone; when that
--   exact phone is verified through WhatsApp, the orders move to the real account.

ALTER TABLE users ADD COLUMN verified_phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_verified_phone ON users(verified_phone) WHERE verified_phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_identities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google','whatsapp','linkedin')),
  provider_id TEXT NOT NULL,          -- Google/LinkedIn "sub", or the E.164 phone for WhatsApp
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  UNIQUE (provider, provider_id)
);
CREATE INDEX IF NOT EXISTS idx_auth_identities_user ON auth_identities(user_id);

CREATE TABLE IF NOT EXISTS user_passkeys (
  credential_id TEXT PRIMARY KEY,     -- base64url
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,           -- base64url COSE public key
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,                    -- JSON array
  device_type TEXT,                   -- singleDevice | multiDevice (synced)
  backed_up INTEGER NOT NULL DEFAULT 0,
  rp_id TEXT NOT NULL,                -- the site the passkey belongs to (main or vendor-app address)
  name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_passkeys_user ON user_passkeys(user_id);

-- WhatsApp sign-in codes. Kept in D1 (not KV): the webhook (Meta's servers) and the person's browser
-- reach different Cloudflare locations, and KV can show a stale "pending" there for up to a minute.
CREATE TABLE IF NOT EXISTS wa_logins (
  code TEXT PRIMARY KEY,              -- "BLX-123456"
  nonce TEXT NOT NULL,                -- matches a cookie in the browser that asked for the code
  next TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','error')),
  user_id INTEGER,
  note TEXT,
  ip TEXT,
  expires_at INTEGER NOT NULL,        -- unix ms
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wa_logins_exp ON wa_logins(expires_at);

ALTER TABLE orders ADD COLUMN guest_token TEXT;
ALTER TABLE orders ADD COLUMN guest_phone TEXT;
CREATE INDEX IF NOT EXISTS idx_orders_guest_token ON orders(guest_token) WHERE guest_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_guest_phone ON orders(guest_phone) WHERE guest_phone IS NOT NULL;
