-- =============================================================================
-- Migration 050: Notification preferences (Phase 65K)
-- Customers (borrowers and lenders) choose, per category and channel, the OPTIONAL messages they get.
-- Mandatory / transactional / regulatory notices (security, KYC, agreements, disbursement, repayment
-- due and receipts, grievance, regulatory) are never stored here: they cannot be switched off.
-- Marketing is opt-in (off unless the customer turns it on — DPDP Act 2023 consent principle).
-- Every change is recorded in an append-only consent log with timestamp and source.
-- =============================================================================

CREATE TABLE IF NOT EXISTS notification_preferences (
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    category VARCHAR(32) NOT NULL CHECK (category IN ('MARKETING', 'PRODUCT_UPDATES', 'NEW_LISTING_ALERTS', 'PERIODIC_SUMMARIES')),
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('EMAIL', 'SMS', 'IN_APP')),
    enabled BOOLEAN NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (auth_user_id, category, channel)
);

CREATE TABLE IF NOT EXISTS notification_preference_events (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    category VARCHAR(32) NOT NULL,
    channel VARCHAR(16) NOT NULL,
    previous_enabled BOOLEAN NOT NULL,
    new_enabled BOOLEAN NOT NULL,
    source VARCHAR(32) NOT NULL CHECK (source IN ('SETTINGS_UI', 'API')),
    notice_version VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_notification_pref_event_change CHECK (previous_enabled <> new_enabled)
);
CREATE INDEX IF NOT EXISTS idx_notification_preference_events_user ON notification_preference_events (auth_user_id, id);

CREATE OR REPLACE FUNCTION prevent_notification_preference_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'NOTIFICATION_CONSENT_LOG_APPEND_ONLY: consent history cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_notification_preference_events_append_only ON notification_preference_events;
CREATE TRIGGER trg_notification_preference_events_append_only BEFORE UPDATE OR DELETE ON notification_preference_events
    FOR EACH ROW EXECUTE FUNCTION prevent_notification_preference_event_mutation();
