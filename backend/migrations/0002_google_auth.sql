-- Migration 0002: Allow nullable phone on users and add Google OAuth identity fields (email, google_sub)
--
-- D1 always enforces foreign keys (equivalent to PRAGMA foreign_keys = ON) and
-- PRAGMA defer_foreign_keys does NOT disable ON DELETE CASCADE. Dropping the
-- users table while restaurants/orders/referrals still reference it triggers an
-- implicit DELETE FROM users and cascades into restaurants and their children.
--
-- Safe strategy: snapshot every table in the FK graph that transitively depends
-- on users, drop them leaf-first (verifying no remaining FK references any
-- dropped parent), recreate the schema with the new users definition, restore
-- all rows in parent-first order, then drop the backups. Zero rows are lost and
-- no CASCADE action can fire because every referencing table is already gone
-- before its parent is dropped.

PRAGMA defer_foreign_keys=ON;

-- 1. Snapshot all rows from every table that references users directly or transitively.
CREATE TABLE __bak_users AS SELECT * FROM users;
CREATE TABLE __bak_restaurants AS SELECT * FROM restaurants;
CREATE TABLE __bak_menu_items AS SELECT * FROM menu_items;
CREATE TABLE __bak_orders AS SELECT * FROM orders;
CREATE TABLE __bak_flash_deals AS SELECT * FROM flash_deals;
CREATE TABLE __bak_commissions AS SELECT * FROM commissions;
CREATE TABLE __bak_subscriptions AS SELECT * FROM subscriptions;
CREATE TABLE __bak_referrals AS SELECT * FROM referrals;
CREATE TABLE __bak_payout_requests AS SELECT * FROM payout_requests;

-- 2. Drop leaf-first so no DROP TABLE ever has a referencing child table left.
DROP TABLE commissions;
DROP TABLE menu_items;
DROP TABLE flash_deals;
DROP TABLE subscriptions;
DROP TABLE payout_requests;
DROP TABLE referrals;
DROP TABLE orders;
DROP TABLE restaurants;
DROP TABLE users;

-- 3. Recreate the schema: users now allows nullable phone and adds email/google_sub.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  google_sub TEXT UNIQUE,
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

CREATE TABLE restaurants (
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

CREATE TABLE menu_items (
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

CREATE TABLE orders (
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

CREATE TABLE flash_deals (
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

CREATE TABLE commissions (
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

CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('free', 'pro')),
  price_da INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE referrals (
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

CREATE TABLE payout_requests (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  amount_da INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  notes TEXT,
  created_at TEXT NOT NULL,
  processed_at TEXT
);

-- 4. Restore all rows in parent-first order.
INSERT INTO users (
  id, phone, email, google_sub, name, role, avatar_url,
  loyalty_points, order_count, preferences, referral_code, referred_by,
  created_at, updated_at
)
SELECT
  id, phone, NULL, NULL, name, role, avatar_url,
  loyalty_points, order_count, preferences, referral_code, referred_by,
  created_at, updated_at
FROM __bak_users;

INSERT INTO restaurants (
  id, owner_id, name, name_ar, username, description, cuisine, image_url,
  cover_url, phone, address, wilaya, latitude, longitude, working_hours,
  is_active, is_verified, delivery_enabled, delivery_radius_km,
  delivery_price_da, free_delivery_min_da, delivery_zones, panic_mode,
  panic_until, commission_rate, subscription_tier, rating, review_count,
  pickup_time, price_level, created_at, updated_at
)
SELECT
  id, owner_id, name, name_ar, username, description, cuisine, image_url,
  cover_url, phone, address, wilaya, latitude, longitude, working_hours,
  is_active, is_verified, delivery_enabled, delivery_radius_km,
  delivery_price_da, free_delivery_min_da, delivery_zones, panic_mode,
  panic_until, commission_rate, subscription_tier, rating, review_count,
  pickup_time, price_level, created_at, updated_at
FROM __bak_restaurants;

INSERT INTO menu_items (
  id, restaurant_id, name, name_ar, description, description_ar,
  price_da, discount_price_da, image_url, category, available,
  stock_quantity, preparation_time_min, created_at, updated_at
)
SELECT
  id, restaurant_id, name, name_ar, description, description_ar,
  price_da, discount_price_da, image_url, category, available,
  stock_quantity, preparation_time_min, created_at, updated_at
FROM __bak_menu_items;

INSERT INTO orders (
  id, order_number, customer_id, restaurant_id, status, items_json,
  subtotal_da, delivery_fee_da, discount_da, total_da, is_delivery,
  delivery_location_json, delivery_notes, cancellation_reason,
  created_at, updated_at
)
SELECT
  id, order_number, customer_id, restaurant_id, status, items_json,
  subtotal_da, delivery_fee_da, discount_da, total_da, is_delivery,
  delivery_location_json, delivery_notes, cancellation_reason,
  created_at, updated_at
FROM __bak_orders;

INSERT INTO flash_deals (
  id, restaurant_id, title, title_ar, description, discount_percent,
  image_url, starts_at, ends_at, is_active, created_at
)
SELECT
  id, restaurant_id, title, title_ar, description, discount_percent,
  image_url, starts_at, ends_at, is_active, created_at
FROM __bak_flash_deals;

INSERT INTO commissions (
  id, restaurant_id, order_id, order_total_da, commission_rate,
  amount_da, is_paid, paid_at, created_at
)
SELECT
  id, restaurant_id, order_id, order_total_da, commission_rate,
  amount_da, is_paid, paid_at, created_at
FROM __bak_commissions;

INSERT INTO subscriptions (
  id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at
)
SELECT
  id, restaurant_id, tier, price_da, status, starts_at, ends_at, created_at
FROM __bak_subscriptions;

INSERT INTO referrals (
  id, referrer_id, referrer_role, referred_id, reward_type,
  reward_label, status, reward_claimed_at, created_at
)
SELECT
  id, referrer_id, referrer_role, referred_id, reward_type,
  reward_label, status, reward_claimed_at, created_at
FROM __bak_referrals;

INSERT INTO payout_requests (
  id, restaurant_id, amount_da, status, notes, created_at, processed_at
)
SELECT
  id, restaurant_id, amount_da, status, notes, created_at, processed_at
FROM __bak_payout_requests;

-- 5. Recreate indexes dropped together with the rebuilt tables.
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub);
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

-- 6. Drop snapshot tables (plain tables, no foreign keys).
DROP TABLE __bak_payout_requests;
DROP TABLE __bak_referrals;
DROP TABLE __bak_subscriptions;
DROP TABLE __bak_commissions;
DROP TABLE __bak_flash_deals;
DROP TABLE __bak_orders;
DROP TABLE __bak_menu_items;
DROP TABLE __bak_restaurants;
DROP TABLE __bak_users;
