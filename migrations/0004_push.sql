-- Web Push: one row per device/app subscription (a phone can hold the B Luxury app and several vendor apps).
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '/',        -- service worker scope: '/', '/seller', '/admin' or '/<slug>/'
  app_name TEXT,                          -- title shown on the alert (B Luxury or the vendor's name)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_ok_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
