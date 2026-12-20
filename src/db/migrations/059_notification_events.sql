-- =============================================================================
-- Migration 059: lifecycle notifications (Phase 73).
-- - in_app_notifications.event_key: one notification per (recipient, event, entity), so a retried
--   action or a re-run scheduled job never sends the same message twice.
-- - Wider category list for the loan journey (agreements, funding, repayments, servicing).
-- Additive only: existing rows keep event_key NULL and are unaffected.
-- =============================================================================

ALTER TABLE in_app_notifications ADD COLUMN IF NOT EXISTS event_key VARCHAR(200);

CREATE UNIQUE INDEX IF NOT EXISTS uq_in_app_notifications_event
    ON in_app_notifications (recipient_id, event_key)
    WHERE event_key IS NOT NULL;

ALTER TABLE in_app_notifications DROP CONSTRAINT IF EXISTS in_app_notifications_category_check;
ALTER TABLE in_app_notifications ADD CONSTRAINT in_app_notifications_category_check
    CHECK (category IN ('APPLICATION', 'UNDERWRITING', 'MARKETPLACE', 'INVESTMENT', 'COMPLIANCE',
                        'AGREEMENT', 'FUNDING', 'REPAYMENT', 'SERVICING'));
