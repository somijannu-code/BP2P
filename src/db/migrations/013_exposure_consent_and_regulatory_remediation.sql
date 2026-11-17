-- =============================================================================
-- Migration 013: Exposure, Consent, Privacy & Regulatory Accuracy Remediation
-- Compliance: RBI NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)
-- Enforces:
--   - Distinct Paragraph 34 (Borrower Approval) & Paragraph 46 (Risk Declaration)
--   - Transaction-bound consent with canonical audit logging
--   - Paragraph 40(1)(i) Borrower Identity Access Audit Trail
--   - Accurate labeling of external exposure (Self-declaration vs External verification)
-- =============================================================================

-- 1. Create Borrower Identity Access Audit Log (Paragraph 40(1)(i))
CREATE TABLE IF NOT EXISTS borrower_identity_access_logs (
    id BIGSERIAL PRIMARY KEY,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    access_type VARCHAR(50) NOT NULL DEFAULT 'COMMITTED_LENDER_DISCLOSURE',
    consent_reference VARCHAR(50) NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    user_agent TEXT NOT NULL,
    accessed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_borrower_identity_access ON borrower_identity_access_logs(lender_id, borrower_id, loan_id);

-- 2. Enhance lender_consent_records with transaction-specific binding & statutory separation
ALTER TABLE lender_consent_records
    ADD COLUMN IF NOT EXISTS borrower_id BIGINT REFERENCES borrower_profiles(participant_id),
    ADD COLUMN IF NOT EXISTS para34_borrower_approval BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS para46_risk_declaration BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS risk_declaration_version VARCHAR(30) DEFAULT 'RBI_P2P_2025_PARA46_V1',
    ADD COLUMN IF NOT EXISTS loan_agreement_version VARCHAR(30) DEFAULT 'LOAN_AGMT_2025_V1',
    ADD COLUMN IF NOT EXISTS interest_rate_bps INTEGER DEFAULT 1350,
    ADD COLUMN IF NOT EXISTS tenure_months INTEGER DEFAULT 12,
    ADD COLUMN IF NOT EXISTS borrower_identity_disclosed BOOLEAN DEFAULT FALSE;

-- 3. Enhance lender_investment_previews with KFS hash tracking
ALTER TABLE lender_investment_previews
    ADD COLUMN IF NOT EXISTS kfs_hash VARCHAR(64);

-- 4. Enhance participant profiles with explicit external exposure verification status and accurate Paragraph 26 exposure constraint
ALTER TABLE lender_profiles
    DROP CONSTRAINT IF EXISTS chk_lender_aggregate_statutory_limit;

ALTER TABLE lender_profiles
    ADD CONSTRAINT chk_lender_aggregate_statutory_limit CHECK (
        (active_platform_investments_paise + declared_outside_p2p_exposure_paise) <= 500000000
    );

ALTER TABLE lender_profiles
    ADD COLUMN IF NOT EXISTS outside_exposure_verification_status VARCHAR(40) DEFAULT 'UNVERIFIED_SELF_DECLARATION'
    CHECK (outside_exposure_verification_status IN ('UNVERIFIED_SELF_DECLARATION', 'INDEPENDENTLY_VERIFIED', 'NOT_APPLICABLE'));

ALTER TABLE borrower_profiles
    ADD COLUMN IF NOT EXISTS outside_debt_verification_status VARCHAR(40) DEFAULT 'UNVERIFIED_SELF_DECLARATION'
    CHECK (outside_debt_verification_status IN ('UNVERIFIED_SELF_DECLARATION', 'BUREAU_EVIDENCED', 'NOT_APPLICABLE'));
