-- =============================================================================
-- Migration 072: Phase 90 (A5) Maker-checker income verification reviews
-- Additive only: no existing tables or rows are dropped or overwritten.
-- Allows authorised staff (UNDERWRITER / OPERATIONS_MAKER / ADMIN) to submit
-- a verified monthly income backed by a document or bank statement, and a
-- different checker (OPERATIONS_CHECKER / ADMIN) to approve or reject it.
-- Approval updates borrower_profiles.verified_monthly_income_paise and
-- borrower_financial_profiles.income_verification_status atomically.
-- =============================================================================

CREATE TABLE IF NOT EXISTS income_verification_reviews (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    financial_profile_id UUID REFERENCES borrower_financial_profiles(id) ON DELETE SET NULL,
    document_id UUID REFERENCES kyc_documents(id) ON DELETE SET NULL,
    verification_method VARCHAR(32) NOT NULL CHECK (
        verification_method IN ('DOCUMENT_VERIFIED', 'BANK_STATEMENT_VERIFIED')
    ),
    verified_monthly_income_paise BIGINT NOT NULL CHECK (verified_monthly_income_paise > 0),
    maker_auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    maker_role VARCHAR(32) NOT NULL,
    maker_note TEXT NOT NULL,
    checker_auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    checker_role VARCHAR(32),
    checker_note TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING_CHECKER' CHECK (
        status IN ('PENDING_CHECKER', 'APPROVED', 'REJECTED')
    ),
    decided_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_income_verif_maker_ne_checker CHECK (
        checker_auth_user_id IS NULL OR checker_auth_user_id <> maker_auth_user_id
    )
);

CREATE INDEX IF NOT EXISTS idx_income_verif_participant ON income_verification_reviews(participant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_income_verif_status ON income_verification_reviews(status);
