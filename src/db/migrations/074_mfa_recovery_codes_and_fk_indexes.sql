-- =============================================================================
-- Migration 074: MFA recovery codes & core foreign-key indexes (additive only)
-- 1. Stores SHA-256 hashed single-use MFA recovery codes for customers & staff
--    so losing an authenticator device does not permanently lock out an account.
-- 2. Adds non-destructive indexes on core high-traffic foreign-key columns.
-- =============================================================================

CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (auth_user_id, code_hash)
);

CREATE INDEX IF NOT EXISTS idx_mfa_recovery_codes_user_unused
    ON mfa_recovery_codes (auth_user_id)
    WHERE used_at IS NULL;

-- Core high-traffic unindexed foreign-key columns
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_application_id ON marketplace_listings (application_id);
CREATE INDEX IF NOT EXISTS idx_loan_servicing_events_loan_id ON loan_servicing_events (loan_id);
CREATE INDEX IF NOT EXISTS idx_verification_cases_consent_record_id ON verification_cases (consent_record_id);
CREATE INDEX IF NOT EXISTS idx_verification_cases_reviewer_user_id ON verification_cases (reviewer_user_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_borrower_id ON borrower_loan_requests (borrower_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_financial_profile_id ON borrower_loan_requests (financial_profile_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_underwriting_app_id ON borrower_loan_requests (underwriting_application_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_underwriting_asmt_id ON borrower_loan_requests (underwriting_assessment_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_verification_case_id ON borrower_loan_requests (verification_case_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_maker_user_id ON borrower_loan_requests (maker_user_id);
CREATE INDEX IF NOT EXISTS idx_borrower_loan_requests_checker_user_id ON borrower_loan_requests (checker_user_id);
CREATE INDEX IF NOT EXISTS idx_p2p_loan_agreements_readiness_eval_id ON p2p_loan_agreements (readiness_evaluation_id);
CREATE INDEX IF NOT EXISTS idx_p2p_loan_agreements_marketplace_listing_id ON p2p_loan_agreements (marketplace_listing_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_schedules_agreement_version_id ON p2p_repayment_schedules (agreement_version_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_schedules_created_by_user_id ON p2p_repayment_schedules (created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_audit_events_actor_user_id ON p2p_repayment_audit_events (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_income_verification_reviews_financial_profile_id ON income_verification_reviews (financial_profile_id);
CREATE INDEX IF NOT EXISTS idx_income_verification_reviews_document_id ON income_verification_reviews (document_id);
CREATE INDEX IF NOT EXISTS idx_income_verification_reviews_maker_user_id ON income_verification_reviews (maker_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_income_verification_reviews_checker_user_id ON income_verification_reviews (checker_auth_user_id);
CREATE INDEX IF NOT EXISTS idx_grievance_messages_sender_auth_user_id ON grievance_messages (sender_auth_user_id);
