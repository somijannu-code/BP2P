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
    lender_id BIGINT REFERENCES lender_profiles(participant_id) ON DELETE SET NULL,
    borrower_id BIGINT REFERENCES borrower_profiles(participant_id) ON DELETE SET NULL,
    loan_id BIGINT REFERENCES loans(id) ON DELETE SET NULL,
    authenticated_actor VARCHAR(100) NOT NULL,
    access_type VARCHAR(50) NOT NULL DEFAULT 'COMMITTED_LENDER_DISCLOSURE',
    access_status VARCHAR(30) NOT NULL DEFAULT 'GRANTED',
    rejection_reason TEXT,
    purpose VARCHAR(100) NOT NULL DEFAULT 'BORROWER_IDENTITY_DISCLOSURE',
    consent_reference VARCHAR(50),
    ip_address VARCHAR(45) NOT NULL,
    user_agent TEXT NOT NULL,
    accessed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE borrower_identity_access_logs
    ADD COLUMN IF NOT EXISTS authenticated_actor VARCHAR(100),
    ADD COLUMN IF NOT EXISTS access_status VARCHAR(30) DEFAULT 'GRANTED',
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(100) DEFAULT 'BORROWER_IDENTITY_DISCLOSURE';

CREATE INDEX IF NOT EXISTS idx_borrower_identity_access ON borrower_identity_access_logs(lender_id, borrower_id, loan_id);

-- 2. Enhance lender_consent_records with transaction-specific binding & statutory separation
ALTER TABLE lender_consent_records
    ADD COLUMN IF NOT EXISTS borrower_id BIGINT REFERENCES borrower_profiles(participant_id),
    ADD COLUMN IF NOT EXISTS para34_borrower_approval BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS para46_risk_declaration BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS risk_declaration_version VARCHAR(30) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS loan_agreement_version VARCHAR(30) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS interest_rate_bps INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS tenure_months INTEGER DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS borrower_identity_disclosed BOOLEAN DEFAULT FALSE;

ALTER TABLE lender_consent_records
    ALTER COLUMN para34_borrower_approval SET DEFAULT FALSE,
    ALTER COLUMN para46_risk_declaration SET DEFAULT FALSE,
    ALTER COLUMN risk_declaration_version DROP DEFAULT,
    ALTER COLUMN loan_agreement_version DROP DEFAULT,
    ALTER COLUMN interest_rate_bps DROP DEFAULT,
    ALTER COLUMN tenure_months DROP DEFAULT;

-- Never backfill historical rows as affirmative consent:
UPDATE lender_consent_records
    SET para34_borrower_approval = FALSE
    WHERE para34_borrower_approval IS NULL;

UPDATE lender_consent_records
    SET para46_risk_declaration = FALSE
    WHERE para46_risk_declaration IS NULL;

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
