-- Web memberships (Stripe hosted Checkout, test mode only). Additive only;
-- worker/web-billing.mjs runs the same schema once on first use. No existing
-- table or column is changed. Card data is never stored here.
CREATE TABLE IF NOT EXISTS web_subscriptions (
  stripe_subscription_id TEXT PRIMARY KEY,
  stripe_customer_id TEXT,
  user_id TEXT,
  price_id TEXT NOT NULL,
  status TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('test')),
  trial_start INTEGER,
  trial_end INTEGER,
  current_period_end INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  ever_trial INTEGER NOT NULL DEFAULT 0,
  paid_periods INTEGER NOT NULL DEFAULT 0,
  payment_failed_at INTEGER,
  refunded_at INTEGER,
  disputed_at INTEGER,
  canceled_at INTEGER,
  duplicate_of TEXT,
  last_event_created INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS web_subscriptions_user ON web_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS web_subscriptions_customer ON web_subscriptions (stripe_customer_id);
CREATE TABLE IF NOT EXISTS web_trial_claims (
  user_id TEXT PRIMARY KEY,
  claimed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_checkout_attempts (
  user_id TEXT PRIMARY KEY,
  attempt_key TEXT NOT NULL,
  session_id TEXT,
  session_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_billing_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  created INTEGER NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_billing_invoices (
  invoice_id TEXT PRIMARY KEY,
  stripe_subscription_id TEXT,
  user_id TEXT,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER,
  outcome TEXT NOT NULL DEFAULT 'failed',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_billing_charges (
  charge_id TEXT PRIMARY KEY,
  payment_intent_id TEXT,
  stripe_subscription_id TEXT,
  user_id TEXT,
  invoice_id TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  paid_at INTEGER,
  period_start INTEGER,
  period_end INTEGER,
  refunded_at INTEGER,
  refunded_amount INTEGER NOT NULL DEFAULT 0,
  disputed_at INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS web_billing_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  user_id TEXT,
  stripe_subscription_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
