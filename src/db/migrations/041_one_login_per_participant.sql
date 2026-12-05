-- =============================================================================
-- Migration 041: One login per customer record (Phase 62, critical security fix)
--
-- Finding: auth_users.participant_id had no uniqueness constraint and the public
-- registration route accepted a participantId from the request body, so a new
-- login could be bound to an existing customer's record (account takeover).
-- The application now refuses this; this index enforces it in the database.
--
-- Preflight: if duplicates already exist the migration stops with a clear message
-- and changes nothing. Duplicates must be reviewed by an operator (they may
-- indicate an attempted takeover) — never resolved automatically.
-- =============================================================================

DO $$
DECLARE
  dup_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO dup_count FROM (
    SELECT participant_id FROM auth_users
    WHERE participant_id IS NOT NULL
    GROUP BY participant_id
    HAVING COUNT(*) > 1
  ) d;
  IF dup_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_041_PREFLIGHT_FAILED: % customer record(s) have more than one login. Review auth_users grouped by participant_id before applying.', dup_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_users_participant
  ON auth_users (participant_id)
  WHERE participant_id IS NOT NULL;
