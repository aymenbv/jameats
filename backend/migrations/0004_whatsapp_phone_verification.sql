-- Migration 0004: Reverse WhatsApp Cloud API phone verification tokens

CREATE TABLE IF NOT EXISTS phone_verifications (
  code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'conflict', 'invalid_phone')),
  verified_phone TEXT,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_phone_verifications_user
  ON phone_verifications(user_id, created_at DESC);
