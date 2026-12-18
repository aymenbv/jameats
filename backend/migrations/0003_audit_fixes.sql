-- Migration 0003: Audit fixes
-- - restaurants.is_open flag (order acceptance / storefront open state)
-- - commissions.subscription_tier snapshot (defaults to 'free' for historical rows)
-- - at most one active subscription per restaurant

ALTER TABLE restaurants ADD COLUMN is_open INTEGER NOT NULL DEFAULT 1;
ALTER TABLE commissions ADD COLUMN subscription_tier TEXT NOT NULL DEFAULT 'free';

-- Deduplicate any pre-existing active subscriptions before enforcing uniqueness.
-- Keep the active row with the latest ends_at (ties: latest created_at, then id).
UPDATE subscriptions
SET status = 'expired'
WHERE status = 'active'
  AND EXISTS (
    SELECT 1
    FROM subscriptions AS current
    WHERE current.restaurant_id = subscriptions.restaurant_id
      AND current.status = 'active'
      AND (
        current.ends_at > subscriptions.ends_at
        OR (current.ends_at = subscriptions.ends_at AND current.created_at > subscriptions.created_at)
        OR (current.ends_at = subscriptions.ends_at AND current.created_at = subscriptions.created_at AND current.id > subscriptions.id)
      )
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_one_active
  ON subscriptions(restaurant_id)
  WHERE status = 'active';
