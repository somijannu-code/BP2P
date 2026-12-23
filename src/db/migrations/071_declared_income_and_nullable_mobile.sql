-- =============================================================================
-- Migration 071: Phase 89 integrity fixes (additive only; no data dropped/reset)
--   1. A1: Allow participants.mobile_number to be NULL until the customer enters
--          a real number (stops sign-up from inventing random 98/99 numbers).
--          PostgreSQL UNIQUE permits multiple NULL values natively.
--   2. A4: Separate borrower-typed declared_monthly_income_paise from
--          verified_monthly_income_paise so self-declared income is never
--          stored or displayed as verified.
--   3. A7: Add auth_users.mfa_pending_secret so staff can rotate their
--          authenticator app without overwriting the active secret before
--          confirmation.
--   4. A10: Remove invented NOT NULL defaults on marketplace_listings metadata
--          columns (borrower_city_tier, borrower_industry, borrower_income_bracket).
-- =============================================================================

ALTER TABLE participants
    ALTER COLUMN mobile_number DROP NOT NULL;

ALTER TABLE borrower_profiles
    ADD COLUMN IF NOT EXISTS declared_monthly_income_paise BIGINT;

ALTER TABLE borrower_profiles
    ALTER COLUMN verified_monthly_income_paise DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'borrower_profiles_declared_monthly_income_positive'
    ) THEN
        ALTER TABLE borrower_profiles
            ADD CONSTRAINT borrower_profiles_declared_monthly_income_positive
            CHECK (declared_monthly_income_paise IS NULL OR declared_monthly_income_paise > 0);
    END IF;
END $$;

ALTER TABLE auth_users
    ADD COLUMN IF NOT EXISTS mfa_pending_secret TEXT;

ALTER TABLE marketplace_listings
    ALTER COLUMN borrower_city_tier DROP NOT NULL,
    ALTER COLUMN borrower_city_tier DROP DEFAULT,
    ALTER COLUMN borrower_industry DROP NOT NULL,
    ALTER COLUMN borrower_industry DROP DEFAULT,
    ALTER COLUMN borrower_income_bracket DROP NOT NULL,
    ALTER COLUMN borrower_income_bracket DROP DEFAULT;
