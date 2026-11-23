-- =============================================================================
-- Migration 027: CA Net-Worth Certification Audit, Maker-Checker Dual Control & Exposure Hardening
-- Phase 22.1: Independent Commitment Integrity, Exposure Concurrency & CA Certification Audit
--
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--   Paragraph 26: ₹50,00,000 Lender Aggregate Limit across all P2P platforms
--                 (Mandatory CA Net-Worth Certificate certifying net worth >= ₹50,00,000 for exposure > ₹10,00,000)
--   Paragraph 32: Board-approved policies & operational governance
--   Paragraph 34: Affirmative individual lender controls & dual-control segregation of duties
--
-- Fail-Safe Rule:
--   A database boolean alone must NOT be considered proof of certification.
--   Higher cap (₹50L) is strictly unavailable without authentic Maker-Checker verification,
--   valid non-expired certificate, and minimum ₹50L certified net worth.
-- =============================================================================

-- 1. Enhance lender_profiles with audit tracking columns for CA verification
ALTER TABLE lender_profiles
  ADD COLUMN IF NOT EXISTS ca_cert_verified_by BIGINT REFERENCES auth_users(id),
  ADD COLUMN IF NOT EXISTS ca_cert_verification_status VARCHAR(32) NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (ca_cert_verification_status IN ('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED')),
  ADD COLUMN IF NOT EXISTS ca_cert_rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS ca_cert_revocation_reason TEXT,
  ADD COLUMN IF NOT EXISTS ca_cert_revoked_at TIMESTAMP WITH TIME ZONE;

-- 2. Create ca_certification_verification_cases table (Dual-Control Maker-Checker Gate)
CREATE TABLE IF NOT EXISTS ca_certification_verification_cases (
    id BIGSERIAL PRIMARY KEY,
    case_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    
    -- Certificate Metadata
    ca_membership_number VARCHAR(30) NOT NULL,
    ca_firm_registration_number VARCHAR(30),
    ca_udin VARCHAR(30) NOT NULL,
    ca_certified_net_worth_paise BIGINT NOT NULL CHECK (ca_certified_net_worth_paise >= 0),
    ca_cert_issue_date DATE NOT NULL,
    ca_cert_expiry_date DATE NOT NULL,
    document_id VARCHAR(255),
    
    -- Verification Lifecycle State Machine
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_MAKER' CHECK (
        status IN ('PENDING_MAKER', 'PENDING_CHECKER', 'VERIFIED', 'REJECTED', 'REVOKED')
    ),
    
    -- Maker Stage (Operations Maker Review)
    maker_user_id BIGINT REFERENCES auth_users(id),
    maker_recommendation VARCHAR(32) CHECK (
        maker_recommendation IN ('RECOMMEND_APPROVE', 'RECOMMEND_REJECT')
    ),
    maker_notes TEXT,
    maker_evaluated_at TIMESTAMP WITH TIME ZONE,
    
    -- Checker Stage (Independent Operations / Admin Checker Decision)
    checker_user_id BIGINT REFERENCES auth_users(id),
    checker_decision VARCHAR(32) CHECK (
        checker_decision IN ('APPROVED', 'REJECTED', 'REVOKED')
    ),
    checker_notes TEXT,
    checker_evaluated_at TIMESTAMP WITH TIME ZONE,
    
    -- Rejection / Revocation Reasons
    decision_reason TEXT,
    
    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    -- Dual-Control Invariant: Checker cannot be Maker
    CONSTRAINT chk_maker_checker_segregation CHECK (
        maker_user_id IS NULL OR checker_user_id IS NULL OR maker_user_id != checker_user_id
    )
);

-- 3. Query Performance & Concurrency Indexes
CREATE INDEX IF NOT EXISTS idx_ca_cases_lender_status
    ON ca_certification_verification_cases(lender_id, status);

CREATE INDEX IF NOT EXISTS idx_ca_cases_udin
    ON ca_certification_verification_cases(ca_udin);

CREATE INDEX IF NOT EXISTS idx_ca_cases_created_at
    ON ca_certification_verification_cases(created_at DESC);
