-- =============================================================================
-- Migration 025: Marketplace Listing Lifecycle & Opportunity Discovery Foundation
-- Phase 21: Model A Manual Marketplace, Loan Request Handoff, Explainable Risk
--           Discovery, Lifecycle State Machine & Immutable State Lineage
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
--                      Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
--                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
--                      Paragraph 40: Borrower Privacy & Identity Redaction on Marketplace
--                      Paragraph 46: Mandatory Statutory Risk Disclosures to Lenders
--                      Model A: Manual Discovery & Explicit Individual Lender Affirmative Selection
-- =============================================================================

-- 1. Relax legacy foreign keys to allow listing creation from borrower_loan_requests prior to loan generation
ALTER TABLE marketplace_listings ALTER COLUMN loan_id DROP NOT NULL;
ALTER TABLE marketplace_listings ALTER COLUMN application_id DROP NOT NULL;

-- 2. Relax target principal check constraint to allow statutory ₹10,00,000 loans
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_target_principal_paise_check;
ALTER TABLE marketplace_listings ADD CONSTRAINT marketplace_listings_target_principal_paise_check
    CHECK (target_principal_paise > 0 AND target_principal_paise <= 100000000);

-- 3. Expand lifecycle status check constraint to include all Phase 21 canonical states
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_status_check;
ALTER TABLE marketplace_listings ADD CONSTRAINT marketplace_listings_status_check
    CHECK (status IN (
        'PENDING_LISTING_REVIEW',
        'ACTIVE',
        'PAUSED',
        'FULLY_FUNDED',
        'EXPIRED',
        'WITHDRAWN',
        'REJECTED',
        -- Preserved for backward compatibility
        'DRAFT',
        'APPROVED_FOR_LISTING',
        'FUNDING_IN_PROGRESS',
        'CLOSED',
        'CANCELLED'
    ));

-- 4. Add Phase 21 specific lineage and underwriting discovery columns
ALTER TABLE marketplace_listings
    ADD COLUMN IF NOT EXISTS loan_request_id UUID REFERENCES borrower_loan_requests(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS borrower_id BIGINT REFERENCES borrower_profiles(participant_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS underwriting_assessment_id UUID REFERENCES underwriting_assessments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS purpose_category VARCHAR(100),
    ADD COLUMN IF NOT EXISTS risk_category VARCHAR(32) CHECK (
        risk_category IS NULL OR risk_category IN ('LOW_RISK', 'MODERATE_RISK', 'HIGH_RISK', 'GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D')
    ),
    ADD COLUMN IF NOT EXISTS internal_score INT CHECK (internal_score IS NULL OR (internal_score BETWEEN 300 AND 900)),
    ADD COLUMN IF NOT EXISTS score_label VARCHAR(128) DEFAULT 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
    ADD COLUMN IF NOT EXISTS indicative_interest_rate_bps INT,
    ADD COLUMN IF NOT EXISTS maker_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS maker_notes TEXT,
    ADD COLUMN IF NOT EXISTS maker_submitted_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS checker_notes TEXT,
    ADD COLUMN IF NOT EXISTS checker_approved_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS withdrawn_reason TEXT,
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
    ADD COLUMN IF NOT EXISTS financial_integrity_hash VARCHAR(64),
    ADD COLUMN IF NOT EXISTS listing_version INT NOT NULL DEFAULT 1;

-- 5. Partial unique index to enforce exactly one active listing per loan request
CREATE UNIQUE INDEX IF NOT EXISTS uq_mkt_loan_request_id
    ON marketplace_listings(loan_request_id)
    WHERE loan_request_id IS NOT NULL;

-- 6. Performance indexes for discovery queries
CREATE INDEX IF NOT EXISTS idx_mkt_status_created ON marketplace_listings(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mkt_risk_category ON marketplace_listings(risk_category);
CREATE INDEX IF NOT EXISTS idx_mkt_auth_user ON marketplace_listings(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_mkt_expires_at ON marketplace_listings(expires_at) WHERE status = 'ACTIVE';

-- 7. Update listing_state_history actor_type to include BORROWER (for voluntary withdrawals)
ALTER TABLE listing_state_history DROP CONSTRAINT IF EXISTS listing_state_history_actor_type_check;
ALTER TABLE listing_state_history ADD CONSTRAINT listing_state_history_actor_type_check
    CHECK (actor_type IN ('ADMIN', 'OPERATIONS', 'SYSTEM_CRON', 'BORROWER'));

-- 8. Add loan_request_id to listing_state_history for audit completeness
ALTER TABLE listing_state_history
    ADD COLUMN IF NOT EXISTS loan_request_id UUID REFERENCES borrower_loan_requests(id) ON DELETE SET NULL;
