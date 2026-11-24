-- =============================================================================
-- Migration 031: Model A P2P Loan Agreement Generation, Participant Acceptance & Pre-Disbursement Readiness
-- Phase 25: Immutable Agreement Drafting, Cryptographic Individual Acceptance & Pre-Disbursement Gate
--
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--   Paragraph 23: Participant Due Diligence (Mandatory CDD before agreement creation)
--   Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap Across All P2P Platforms
--   Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap Across All P2P Platforms
--   Paragraph 28: ₹50,00,000 / ₹50,000 Single Lender-to-Borrower Exposure Cap Across All P2P Platforms
--   Paragraph 29: 36 Months Maximum Loan Tenure Cap
--   Paragraph 32: Board-approved policies (Participant Eligibility & Loan Contract Rules)
--   Paragraph 34: Matching/mapping, affirmative individual lender approval, and execution
--                 of loan contracts before disbursement
--   Paragraph 40: Mandatory Disclosures (Principal, interest, fees, lender-wise schedules)
--   Paragraph 46: Risk declaration and prohibition on assured returns
--
-- Scope Boundary: TOTAL FINANCIAL ISOLATION.
--   Zero real loans created, zero escrow transfers, zero ledger/subledger lines.
--   Contract drafting, versioning, cryptographic acceptance, and readiness evaluation only.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Create p2p_loan_agreements table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreements (
    id BIGSERIAL PRIMARY KEY,
    agreement_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_number VARCHAR(64) NOT NULL UNIQUE,
    loan_request_id UUID NOT NULL REFERENCES borrower_loan_requests(id) ON DELETE RESTRICT,
    readiness_evaluation_id BIGINT REFERENCES loan_formation_readiness_evaluations(id) ON DELETE RESTRICT,
    marketplace_listing_id BIGINT REFERENCES marketplace_listings(id) ON DELETE SET NULL,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    current_version_number INT NOT NULL DEFAULT 1 CHECK (current_version_number > 0),
    status VARCHAR(32) NOT NULL DEFAULT 'AGREEMENT_DRAFT' CHECK (
        status IN (
            'AGREEMENT_DRAFT',
            'AGREEMENT_PENDING_ACCEPTANCE',
            'PARTIAL_ACCEPTANCE',
            'ALL_PARTIES_ACCEPTED',
            'PRE_DISBURSEMENT_READY',
            'CANCELLED',
            'EXPIRED',
            'INVALIDATED',
            'REJECTED',
            'SUPERSEDED'
        )
    ),
    
    -- Integer-Paise Commercial & Financial Terms (Decimal-Safe)
    principal_amount_paise BIGINT NOT NULL CHECK (principal_amount_paise > 0),
    interest_rate_bps INT NOT NULL CHECK (interest_rate_bps > 0),
    tenure_months INT NOT NULL CHECK (tenure_months > 0 AND tenure_months <= 36), -- RBI Para 29
    monthly_emi_paise BIGINT NOT NULL CHECK (monthly_emi_paise > 0),
    total_repayment_paise BIGINT NOT NULL CHECK (total_repayment_paise >= principal_amount_paise),
    origination_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (origination_fee_paise >= 0),
    
    -- Participant Acceptance Metrics
    participating_lenders_count INT NOT NULL CHECK (participating_lenders_count > 0),
    accepted_lenders_count INT NOT NULL DEFAULT 0 CHECK (accepted_lenders_count >= 0),
    borrower_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    all_parties_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    is_pre_disbursement_ready BOOLEAN NOT NULL DEFAULT FALSE,
    
    -- Expiry & Lifecycle
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    cancellation_reason TEXT,
    invalidated_at TIMESTAMP WITH TIME ZONE,
    invalidation_reason TEXT,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT chk_p2p_accepted_lenders_count CHECK (accepted_lenders_count <= participating_lenders_count)
);

CREATE INDEX IF NOT EXISTS idx_p2p_agreements_borrower_id ON p2p_loan_agreements(borrower_id);
CREATE INDEX IF NOT EXISTS idx_p2p_agreements_loan_request_id ON p2p_loan_agreements(loan_request_id);
CREATE INDEX IF NOT EXISTS idx_p2p_agreements_status ON p2p_loan_agreements(status);

-- -----------------------------------------------------------------------------
-- 2. Create p2p_loan_agreement_versions table (Immutable Versions)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreement_versions (
    id BIGSERIAL PRIMARY KEY,
    version_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    version_number INT NOT NULL CHECK (version_number > 0),
    
    -- Cryptographic Content Hash (SHA-256 of Canonical Terms)
    content_hash VARCHAR(64) NOT NULL,
    
    -- Complete Structured Canonical Contract Terms
    agreement_terms JSONB NOT NULL,
    rendered_agreement_text TEXT NOT NULL,
    
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (
        status IN ('ACTIVE', 'SUPERSEDED', 'INVALIDATED')
    ),
    invalidation_reason TEXT,
    invalidated_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT uq_p2p_loan_agreement_version UNIQUE (agreement_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_p2p_agreement_versions_agreement_id ON p2p_loan_agreement_versions(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_agreement_versions_content_hash ON p2p_loan_agreement_versions(content_hash);

-- -----------------------------------------------------------------------------
-- 3. Create p2p_loan_agreement_lender_participations table (Model A Lender Shares)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreement_lender_participations (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_version_id BIGINT NOT NULL REFERENCES p2p_loan_agreement_versions(id) ON DELETE RESTRICT,
    commitment_id BIGINT NOT NULL REFERENCES lender_commitments(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    committed_amount_paise BIGINT NOT NULL CHECK (
        committed_amount_paise > 0 AND committed_amount_paise <= 5000000 -- ₹50,000 RBI Para 28 cap
    ),
    share_bps INT NOT NULL CHECK (share_bps > 0 AND share_bps <= 10000),
    monthly_emi_share_paise BIGINT NOT NULL CHECK (monthly_emi_share_paise > 0),
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT uq_p2p_lender_part_version_lender UNIQUE (agreement_version_id, lender_id),
    CONSTRAINT uq_p2p_lender_part_version_commitment UNIQUE (agreement_version_id, commitment_id)
);

CREATE INDEX IF NOT EXISTS idx_p2p_lender_parts_agreement_id ON p2p_loan_agreement_lender_participations(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_lender_parts_lender_id ON p2p_loan_agreement_lender_participations(lender_id);

-- -----------------------------------------------------------------------------
-- 4. Create p2p_loan_agreement_acceptances table (Explicit Affirmative Consent)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreement_acceptances (
    id BIGSERIAL PRIMARY KEY,
    acceptance_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_version_id BIGINT NOT NULL REFERENCES p2p_loan_agreement_versions(id) ON DELETE RESTRICT,
    version_number INT NOT NULL CHECK (version_number > 0),
    
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    participant_role VARCHAR(32) NOT NULL CHECK (participant_role IN ('BORROWER', 'LENDER')),
    commitment_id BIGINT REFERENCES lender_commitments(id) ON DELETE RESTRICT,
    
    -- Exact Cryptographic Content Hash Binding
    content_hash VARCHAR(64) NOT NULL,
    accepted_terms_hash VARCHAR(64) NOT NULL,
    
    acceptance_status VARCHAR(32) NOT NULL DEFAULT 'ACCEPTED' CHECK (
        acceptance_status IN ('ACCEPTED', 'REJECTED', 'INVALIDATED')
    ),
    acceptance_method VARCHAR(32) NOT NULL DEFAULT 'EXPLICIT_AFFIRMATIVE_CLICK' CHECK (
        acceptance_method IN ('EXPLICIT_AFFIRMATIVE_CLICK', 'OTP_AUTHENTICATED_CLICK', 'DIGITAL_SIGNATURE')
    ),
    
    ip_address VARCHAR(64) NOT NULL DEFAULT '127.0.0.1',
    user_agent TEXT NOT NULL DEFAULT 'Bankscart-Institutional-P2P/1.0',
    accepted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    invalidation_reason TEXT,
    invalidated_at TIMESTAMP WITH TIME ZONE,
    
    -- Invariant: One active acceptance per participant per agreement version
    CONSTRAINT uq_p2p_participant_version_acceptance UNIQUE (agreement_version_id, participant_id),
    CONSTRAINT chk_p2p_lender_commitment_ref CHECK (
        (participant_role = 'LENDER' AND commitment_id IS NOT NULL) OR
        (participant_role = 'BORROWER' AND commitment_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_p2p_acceptances_agreement_id ON p2p_loan_agreement_acceptances(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_acceptances_participant ON p2p_loan_agreement_acceptances(participant_id);

-- -----------------------------------------------------------------------------
-- 5. Create p2p_loan_agreement_readiness_evaluations table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreement_readiness_evaluations (
    id BIGSERIAL PRIMARY KEY,
    evaluation_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_version_id BIGINT NOT NULL REFERENCES p2p_loan_agreement_versions(id) ON DELETE RESTRICT,
    
    evaluation_status VARCHAR(32) NOT NULL CHECK (
        evaluation_status IN ('EVALUATING', 'PRE_DISBURSEMENT_READY', 'READINESS_BLOCKED', 'REVOKED')
    ),
    is_ready BOOLEAN NOT NULL DEFAULT FALSE,
    gate_results JSONB NOT NULL DEFAULT '[]'::jsonb,
    blockers JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_hash VARCHAR(64) NOT NULL,
    
    evaluated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_readiness_agreement_id ON p2p_loan_agreement_readiness_evaluations(agreement_id);

-- -----------------------------------------------------------------------------
-- 6. Create p2p_loan_agreement_audit_events table (Append-Only Audit Trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_loan_agreement_audit_events (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_uuid UUID NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    actor_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    actor_role VARCHAR(64) NOT NULL,
    from_status VARCHAR(64),
    to_status VARCHAR(64) NOT NULL,
    notes TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_agreement_audit_events_agreement_id ON p2p_loan_agreement_audit_events(agreement_id);

-- -----------------------------------------------------------------------------
-- 7. Database Triggers for Strict Audit Log Immutability
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_p2p_loan_agreement_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited on p2p_loan_agreement_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_loan_agreement_audit_events_immutability ON p2p_loan_agreement_audit_events;

CREATE TRIGGER trg_p2p_loan_agreement_audit_events_immutability
BEFORE UPDATE OR DELETE ON p2p_loan_agreement_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_p2p_loan_agreement_audit_events_mutation();

CREATE OR REPLACE FUNCTION prevent_p2p_loan_agreement_audit_events_truncate()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: TRUNCATE operation is strictly prohibited on p2p_loan_agreement_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_loan_agreement_audit_events_truncate ON p2p_loan_agreement_audit_events;

CREATE TRIGGER trg_p2p_loan_agreement_audit_events_truncate
BEFORE TRUNCATE ON p2p_loan_agreement_audit_events
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_p2p_loan_agreement_audit_events_truncate();
