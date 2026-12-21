-- =============================================================================
-- Migration 065: customer language preference (Phase 75)
-- Additive only. Saves each borrower's or lender's chosen language (English or Hindi) so the portal
-- and their loan-journey notifications (in-app and email) use it on every device. Default English.
-- =============================================================================

ALTER TABLE participants ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(5) NOT NULL DEFAULT 'en';

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_preferred_language_check') THEN
        ALTER TABLE participants ADD CONSTRAINT participants_preferred_language_check CHECK (preferred_language IN ('en', 'hi'));
    END IF;
END $$;
