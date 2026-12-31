-- #305 web billing corrections and #311 reconciliation rotation. Additive only;
-- worker/web-billing.mjs and worker/membership.mjs also add missing columns on
-- first use so existing databases migrate without a separate deploy step.
ALTER TABLE web_billing_charges ADD COLUMN payment_intent_id TEXT;
ALTER TABLE web_billing_charges ADD COLUMN invoice_id TEXT;
ALTER TABLE web_billing_charges ADD COLUMN amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_billing_charges ADD COLUMN paid_at INTEGER;
ALTER TABLE web_billing_charges ADD COLUMN period_start INTEGER;
ALTER TABLE web_billing_charges ADD COLUMN period_end INTEGER;
ALTER TABLE web_billing_charges ADD COLUMN refunded_at INTEGER;
ALTER TABLE web_billing_charges ADD COLUMN refunded_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE web_billing_charges ADD COLUMN disputed_at INTEGER;
CREATE INDEX IF NOT EXISTS web_billing_charges_payment_intent ON web_billing_charges (payment_intent_id);
CREATE INDEX IF NOT EXISTS web_billing_charges_subscription ON web_billing_charges (stripe_subscription_id);
ALTER TABLE web_subscriptions ADD COLUMN last_checked_at TEXT;
ALTER TABLE apple_subscriptions ADD COLUMN last_checked_at INTEGER;
