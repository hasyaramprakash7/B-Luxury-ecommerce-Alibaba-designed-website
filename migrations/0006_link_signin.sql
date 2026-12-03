-- 0006: a signed-in person can add WhatsApp to their own account (backup way in).
-- When link_user is set, a verified code attaches the phone to that account instead of signing in.
ALTER TABLE wa_logins ADD COLUMN link_user INTEGER;
