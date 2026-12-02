-- Approval workflow + main (super) admin. Existing vendors/users stay live (approved/active).
ALTER TABLE vendors ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'pending';   -- pending | approved | rejected
ALTER TABLE vendors ADD COLUMN approval_note TEXT;
ALTER TABLE vendors ADD COLUMN approved_at TEXT;
ALTER TABLE vendors ADD COLUMN approved_by INTEGER;
UPDATE vendors SET approval_status = 'approved', approved_at = datetime('now');
UPDATE vendors SET theme_color = '#0a5c4c' WHERE theme_color = '#ff6a00';

ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active';              -- active | pending | rejected | suspended
ALTER TABLE users ADD COLUMN is_super INTEGER NOT NULL DEFAULT 0;                 -- 1 = main admin (role stays 'admin')
ALTER TABLE users ADD COLUMN approved_by INTEGER;
ALTER TABLE users ADD COLUMN approved_at TEXT;
ALTER TABLE users ADD COLUMN last_login_at TEXT;
ALTER TABLE users ADD COLUMN signup_ip TEXT;
CREATE INDEX idx_vendors_approval ON vendors(approval_status);
CREATE INDEX idx_users_status ON users(status);
