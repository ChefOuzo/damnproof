CREATE TABLE IF NOT EXISTS square_billing_customers (
  tenant_id TEXT PRIMARY KEY,
  square_customer_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS square_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  square_subscription_id TEXT NOT NULL UNIQUE,
  square_customer_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS square_pending_subscriptions (
  square_subscription_id TEXT PRIMARY KEY,
  square_customer_id TEXT NOT NULL,
  plan_variation_id TEXT,
  status TEXT NOT NULL,
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
