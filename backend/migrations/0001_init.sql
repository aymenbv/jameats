-- JamEats Cloudflare D1 (SQLite) Schema
-- Migration 0001: Core tables for users, auth OTP, restaurants, menu, orders, deals, commissions, subscriptions, referrals, payouts, settings

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'vendor', 'admin')),
  avatar_url TEXT,
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  order_count INTEGER NOT NULL DEFAULT 0,
  preferences TEXT NOT NULL DEFAULT '{}',
  referral_code TEXT UNIQUE,
  referred_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'vendor', 'admin')),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_ar TEXT,
  username TEXT UNIQUE NOT NULL,
  description TEXT,
  cuisine TEXT,
  image_url TEXT,
  cover_url TEXT,
  phone TEXT,
  address TEXT,
  wilaya TEXT,
  latitude REAL,
  longitude REAL,
  working_hours TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_verified INTEGER NOT NULL DEFAULT 0,
  delivery_enabled INTEGER NOT NULL DEFAULT 0,
  delivery_radius_km REAL NOT NULL DEFAULT 5.0,
  delivery_price_da INTEGER NOT NULL DEFAULT 200,
  free_delivery_min_da INTEGER,
  delivery_zones TEXT NOT NULL DEFAULT '[]',
  panic_mode INTEGER NOT NULL DEFAULT 0,
  panic_until TEXT,
  commission_rate REAL NOT NULL DEFAULT 5.0,
  subscription_tier TEXT NOT NULL DEFAULT 'free' CHECK (subscription_tier IN ('free', 'pro')),
  rating REAL NOT NULL DEFAULT 0.0,
  review_count INTEGER NOT NULL DEFAULT 0,
  pickup_time INTEGER NOT NULL DEFAULT 15,
  price_level INTEGER NOT NULL DEFAULT 2,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  name_ar TEXT,
  description TEXT,
  description_ar TEXT,
  price_da INTEGER NOT NULL,
  discount_price_da INTEGER,
  image_url TEXT,
  category TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  preparation_time_min INTEGER NOT NULL DEFAULT 15,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number INTEGER UNIQUE NOT NULL,
  customer_id TEXT NOT NULL REFERENCES users(id),
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cooking', 'ready', 'delivered', 'cancelled')),
  items_json TEXT NOT NULL DEFAULT '[]',
  subtotal_da INTEGER NOT NULL,
  delivery_fee_da INTEGER NOT NULL DEFAULT 0,
  discount_da INTEGER NOT NULL DEFAULT 0,
  total_da INTEGER NOT NULL,
  is_delivery INTEGER NOT NULL DEFAULT 0,
  delivery_location_json TEXT,
  delivery_notes TEXT,
  cancellation_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS flash_deals (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_ar TEXT,
  description TEXT,
  discount_percent INTEGER NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
  image_url TEXT,
  starts_at TEXT,
  ends_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commissions (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_total_da INTEGER NOT NULL,
  commission_rate REAL NOT NULL,
  amount_da INTEGER NOT NULL,
  is_paid INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('free', 'pro')),
  price_da INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referrer_role TEXT NOT NULL CHECK (referrer_role IN ('customer', 'vendor', 'admin')),
  referred_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_type TEXT NOT NULL CHECK (reward_type IN ('commission_free_month', 'credit_500_da')),
  reward_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'claimed')),
  reward_claimed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payout_requests (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  amount_da INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  notes TEXT,
  created_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  default_commission_rate REAL NOT NULL DEFAULT 5.0,
  pro_plan_price_da INTEGER NOT NULL DEFAULT 5000,
  customer_referral_reward_da INTEGER NOT NULL DEFAULT 500,
  vendor_referral_free_months INTEGER NOT NULL DEFAULT 1,
  maintenance_mode INTEGER NOT NULL DEFAULT 0,
  support_phone TEXT NOT NULL DEFAULT '+213555000000',
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO counters (name, value) VALUES ('orders', 1000);
INSERT OR IGNORE INTO platform_settings (
  id, default_commission_rate, pro_plan_price_da, customer_referral_reward_da,
  vendor_referral_free_months, maintenance_mode, support_phone, updated_at
) VALUES ('default', 5.0, 5000, 500, 1, 0, '+213555000000', '2026-01-01T00:00:00.000Z');

CREATE INDEX IF NOT EXISTS idx_restaurants_owner ON restaurants(owner_id);
CREATE INDEX IF NOT EXISTS idx_restaurants_active ON restaurants(is_active, is_verified);
CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant ON menu_items(restaurant_id, available);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status ON orders(restaurant_id, status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_flash_deals_active ON flash_deals(is_active, ends_at);
CREATE INDEX IF NOT EXISTS idx_commissions_restaurant ON commissions(restaurant_id, is_paid);
CREATE INDEX IF NOT EXISTS idx_subscriptions_restaurant ON subscriptions(restaurant_id, status);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id, status);
CREATE INDEX IF NOT EXISTS idx_payouts_restaurant ON payout_requests(restaurant_id, status);
