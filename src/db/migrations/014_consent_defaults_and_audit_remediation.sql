-- =============================================================================
-- Migration 014: Forward Remediation for Consent Defaults & PII Audit Gating
-- Compliance: RBI NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)
-- Enforces:
--   - Safe affirmative consent defaults: DEFAULT FALSE for Paragraph 34 & Paragraph 46
--   - Non-affirmative historical rows: Never backfill null/missing consent as affirmative
--   - Elimination of generic transaction-term defaults (interest rate, tenure, versions)
--   - Structured access status & rejection tracking in borrower_identity_access_logs
--   - Preserves migration 013 checksum (79720ae63bf448d35aba545494a2917b7416f54bf96e4a680b1f39875eb2e5be)
-- =============================================================================

-- 1. Enforce strict DEFAULT FALSE for consent columns
ALTER TABLE lender_consent_records
    ALTER COLUMN para34_borrower_approval SET DEFAULT FALSE,
    ALTER COLUMN para46_risk_declaration SET DEFAULT FALSE;

-- 2. Drop generic defaults on transaction terms to prevent silent mispricing
ALTER TABLE lender_consent_records
    ALTER COLUMN risk_declaration_version DROP DEFAULT,
    ALTER COLUMN loan_agreement_version DROP DEFAULT,
    ALTER COLUMN interest_rate_bps DROP DEFAULT,
    ALTER COLUMN tenure_months DROP DEFAULT;

-- 3. Fail-closed historical non-affirmative consent (Never backfill affirmative)
UPDATE lender_consent_records
    SET para34_borrower_approval = FALSE
    WHERE para34_borrower_approval IS NULL;

UPDATE lender_consent_records
    SET para46_risk_declaration = FALSE
    WHERE para46_risk_declaration IS NULL;

-- 4. Enhance borrower_identity_access_logs with structured audit attributes
ALTER TABLE borrower_identity_access_logs
    ADD COLUMN IF NOT EXISTS authenticated_actor VARCHAR(100),
    ADD COLUMN IF NOT EXISTS access_status VARCHAR(30) DEFAULT 'GRANTED',
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(100) DEFAULT 'BORROWER_IDENTITY_DISCLOSURE';

-- 5. Allow null foreign keys on rejected unauthorized requests to enable safe fail-closed audit logging
ALTER TABLE borrower_identity_access_logs
    ALTER COLUMN lender_id DROP NOT NULL,
    ALTER COLUMN borrower_id DROP NOT NULL,
    ALTER COLUMN loan_id DROP NOT NULL,
    ALTER COLUMN consent_reference DROP NOT NULL;
