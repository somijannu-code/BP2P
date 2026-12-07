-- =============================================================================
-- Migration 052: Borrower identity disclosure on the Model A flow (Phase 65P, finding F65-23)
-- Real Model A listings have no legacy loans row, so every disclosure-log entry also records the
-- marketplace listing it concerns (additive; existing rows keep NULL).
-- =============================================================================

ALTER TABLE borrower_identity_access_logs
    ADD COLUMN IF NOT EXISTS marketplace_listing_id BIGINT REFERENCES marketplace_listings(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_borrower_identity_access_listing ON borrower_identity_access_logs (marketplace_listing_id, lender_id);
