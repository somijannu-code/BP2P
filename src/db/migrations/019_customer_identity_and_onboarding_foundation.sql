-- =============================================================================
-- Migration 019: Customer Identity, Role Selection & Onboarding Foundation
-- Phase 17: Bankscart Customer Onboarding State Machine & Email Verification
-- Forward-only migration; preserves Migrations 001-018 immutable checksums.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Email Verification Tokens (CSPRNG Tokens with SHA-256 Storage & Expiry)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS auth_email_verification_tokens (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ip_address VARCHAR(64),
    user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_email_verify_user ON auth_email_verification_tokens(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_email_verify_hash ON auth_email_verification_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_email_verify_expires ON auth_email_verification_tokens(expires_at);

-- -----------------------------------------------------------------------------
-- 2. Customer Onboarding Progress & State Machine Persistence
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS onboarding_progress (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL UNIQUE REFERENCES auth_users(id) ON DELETE CASCADE,
    participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL,
    selected_role VARCHAR(32) NOT NULL CHECK (selected_role IN ('BORROWER', 'LENDER')),
    current_step VARCHAR(64) NOT NULL DEFAULT 'ROLE_SELECTION',
    state VARCHAR(64) NOT NULL DEFAULT 'ACCOUNT_CREATED' CHECK (state IN (
        'ACCOUNT_CREATED',
        'EMAIL_VERIFICATION_PENDING',
        'EMAIL_VERIFIED',
        'ROLE_SELECTED',
        'PROFILE_INCOMPLETE',
        'PROFILE_COMPLETED',
        'KYC_PENDING',
        'KYC_IN_PROGRESS',
        'KYC_VERIFIED',
        'BANK_VERIFICATION_PENDING',
        'BANK_VERIFIED',
        'REVIEW_PENDING',
        'APPROVED',
        'REJECTED',
        'SUSPENDED'
    )),
    step_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    completed_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_active_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_onboarding_progress_user ON onboarding_progress(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_onboarding_progress_state ON onboarding_progress(state);
CREATE INDEX IF NOT EXISTS idx_onboarding_progress_role ON onboarding_progress(selected_role);

-- -----------------------------------------------------------------------------
-- 3. Update Consent Purpose Description for Bankscart Platform
-- -----------------------------------------------------------------------------

UPDATE consent_purposes 
SET description = 'Terms governing usage of Bankscart P2P platform.' 
WHERE purpose_code = 'TERMS_OF_SERVICE';
