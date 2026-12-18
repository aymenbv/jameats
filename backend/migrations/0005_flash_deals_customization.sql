-- Migration 0005: Customizable Flash Deals (all-menu or selected items with custom price & optional quantity cap)

ALTER TABLE flash_deals ADD COLUMN scope TEXT NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'items'));
ALTER TABLE flash_deals ADD COLUMN max_quantity INTEGER CHECK (max_quantity IS NULL OR max_quantity > 0);
ALTER TABLE flash_deals ADD COLUMN sold_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0);

CREATE TABLE IF NOT EXISTS flash_deal_items (
  deal_id TEXT NOT NULL REFERENCES flash_deals(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  deal_price_da INTEGER NOT NULL CHECK (deal_price_da > 0),
  max_quantity INTEGER CHECK (max_quantity IS NULL OR max_quantity > 0),
  sold_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0),
  PRIMARY KEY (deal_id, menu_item_id)
);

CREATE INDEX IF NOT EXISTS idx_flash_deal_items_menu
  ON flash_deal_items(menu_item_id);

CREATE INDEX IF NOT EXISTS idx_flash_deals_restaurant
  ON flash_deals(restaurant_id, created_at DESC);
