-- Phase 84 (additive): lender saved searches with optional new-listing alerts, a lender watchlist,
-- and a SECURITY category for in-app notifications (password, two-step and new-device alerts).
-- Model A is unchanged: an alert or a watchlist entry never creates a commitment. A lender still
-- opens the listing, reads the risk disclosure and confirms each commitment personally.
CREATE TABLE IF NOT EXISTS lender_saved_searches (
  id BIGSERIAL PRIMARY KEY,
  lender_participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  name VARCHAR(60) NOT NULL,
  criteria_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  CONSTRAINT lender_saved_searches_name_not_blank CHECK (length(btrim(name)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_lender_saved_searches_lender ON lender_saved_searches (lender_participant_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lender_saved_searches_alerts ON lender_saved_searches (alerts_enabled) WHERE deleted_at IS NULL AND alerts_enabled;

CREATE TABLE IF NOT EXISTS lender_watchlist (
  lender_participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (lender_participant_id, listing_id)
);
CREATE INDEX IF NOT EXISTS idx_lender_watchlist_listing ON lender_watchlist (listing_id);

ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_category_check;
ALTER TABLE in_app_notifications ADD CONSTRAINT in_app_notifications_category_check
    CHECK (category IN ('APPLICATION', 'UNDERWRITING', 'MARKETPLACE', 'INVESTMENT', 'COMPLIANCE',
                        'AGREEMENT', 'FUNDING', 'REPAYMENT', 'SERVICING', 'SECURITY'));
