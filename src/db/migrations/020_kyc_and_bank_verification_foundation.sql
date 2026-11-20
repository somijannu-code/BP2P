-- =============================================================================
-- Migration 020: Bankscart KYC, Identity & Bank Verification Foundation
-- Phase 18: Provider Abstraction, Verification Cases, Lifecycle Status & Maker-Checker Reviews
-- Forward-only migration; preserves Migrations 001-019 immutable checksums.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Additional DPDP Act 2023 Purpose-Specific Consent Records
-- -----------------------------------------------------------------------------

INSERT INTO consent_purposes (
    purpose_code,
    title,
    description,
    is_mandatory,
    applicable_party,
    version,
    processing_legal_basis,
    legal_basis_status,
    statutory_legal_source,
    is_active
) VALUES 
(
    'CKYC_PROCESSING',
    'Central KYC Registry (CKYCR) Search & Retrieval',
    'Authorization to query CERSAI Central KYC Registry to retrieve verified KYC records pursuant to RBI KYC Directions 2025 §55.',
    TRUE,
    'ALL',
    'v1.0',
    'LEGAL_OBLIGATION',
    'VERIFIED_LEGAL_OBLIGATION',
    'RBI KYC Master Directions 2025 §55 & PML Rules 2005 Rule 9A',
    TRUE
),
(
    'AADHAAR_OFFLINE_VERIFICATION',
    'Offline Aadhaar XML / DigiLocker Verification',
    'Authorization to verify identity via customer-directed DigiLocker XML digest without storing raw 12-digit Aadhaar number.',
    FALSE,
    'ALL',
    'v1.0',
    'CONSENT',
    'VERIFIED_CONSENT',
    'Aadhaar Act 2016 §29 & RBI KYC Master Directions 2025 §16',
    TRUE
)
ON CONFLICT (purpose_code) DO UPDATE SET
    is_mandatory = EXCLUDED.is_mandatory,
    description = EXCLUDED.description;

-- -----------------------------------------------------------------------------
-- 2. Verification Cases (Controlled Verification Lifecycle & Result Normalization)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS verification_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL,
    verification_type VARCHAR(32) NOT NULL CHECK (
        verification_type IN ('PAN', 'BANK_ACCOUNT', 'CKYC', 'AADHAAR_OFFLINE', 'DOCUMENT')
    ),
    provider_name VARCHAR(64) NOT NULL,
    provider_reference VARCHAR(128),
    status VARCHAR(32) NOT NULL DEFAULT 'NOT_STARTED' CHECK (
        status IN (
            'NOT_STARTED',
            'CONSENT_REQUIRED',
            'CONSENT_GRANTED',
            'INITIATED',
            'PENDING',
            'SUBMITTED',
            'PROCESSING',
            'VERIFIED',
            'FAILED',
            'REJECTED',
            'EXPIRED',
            'MANUAL_REVIEW',
            'CANCELLED'
        )
    ),
    input_identifier_masked VARCHAR(64) NOT NULL,
    blind_index VARCHAR(64),
    encrypted_data JSONB,
    match_score INT CHECK (match_score BETWEEN 0 AND 100),
    retry_count INT NOT NULL DEFAULT 0,
    max_retries INT NOT NULL DEFAULT 3,
    consent_record_id UUID REFERENCES customer_consent_records(id) ON DELETE SET NULL,
    review_status VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUIRED' CHECK (
        review_status IN (
            'NOT_REQUIRED',
            'REVIEW_PENDING',
            'REVIEW_IN_PROGRESS',
            'VERIFIED_BY_REVIEW',
            'REJECTED_BY_REVIEW',
            'ESCALATED'
        )
    ),
    reviewer_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    reviewer_decision VARCHAR(32),
    reviewer_notes TEXT,
    normalized_result JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_code VARCHAR(64),
    error_message TEXT,
    is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uq_user_verification_type UNIQUE (auth_user_id, verification_type)
);

CREATE INDEX IF NOT EXISTS idx_verif_cases_user ON verification_cases(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_verif_cases_participant ON verification_cases(participant_id);
CREATE INDEX IF NOT EXISTS idx_verif_cases_type ON verification_cases(verification_type);
CREATE INDEX IF NOT EXISTS idx_verif_cases_status ON verification_cases(status);
CREATE INDEX IF NOT EXISTS idx_verif_cases_review_status ON verification_cases(review_status);
CREATE INDEX IF NOT EXISTS idx_verif_cases_blind_index ON verification_cases(blind_index);

-- -----------------------------------------------------------------------------
-- 3. Verification Review Events (Maker-Checker Audit Trail & Segregation of Duties)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS verification_review_events (
    id BIGSERIAL PRIMARY KEY,
    case_id UUID NOT NULL REFERENCES verification_cases(id) ON DELETE CASCADE,
    action_type VARCHAR(32) NOT NULL CHECK (
        action_type IN (
            'REVIEW_INITIATED',
            'MAKER_RECOMMENDED',
            'CHECKER_APPROVED',
            'CHECKER_REJECTED',
            'ESCALATED',
            'RETRY_PERMITTED'
        )
    ),
    actor_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    actor_role VARCHAR(32) NOT NULL,
    previous_status VARCHAR(32) NOT NULL,
    new_status VARCHAR(32) NOT NULL,
    reason TEXT NOT NULL,
    action_payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_verif_reviews_case ON verification_review_events(case_id);
CREATE INDEX IF NOT EXISTS idx_verif_reviews_actor ON verification_review_events(actor_user_id);
