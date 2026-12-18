-- Migration 0002: Allow nullable phone on users and add Google OAuth identity fields (email, google_sub)

PRAGMA defer_foreign_keys=ON;

CREATE TABLE users_new (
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
  referred_by TEXT REFERENCES users_new(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO users_new (
  id, phone, email, google_sub, name, role, avatar_url,
  loyalty_points, order_count, preferences, referral_code, referred_by, created_at, updated_at
)
SELECT
  id, phone, NULL, NULL, name, role, avatar_url,
  loyalty_points, order_count, preferences, referral_code, referred_by, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub);

PRAGMA defer_foreign_keys=OFF;
