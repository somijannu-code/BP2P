-- =============================================================================
-- Migration 028: Commitment Aggregation & Loan Formation Readiness Foundation
-- Phase 23: Model A Manual Marketplace & Loan Formation Readiness Dual Control
--
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--   Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap Across All P2P Platforms
--                 (Mandatory CA Net-Worth Certificate certifying net worth >= ₹50,00,000 for exposure > ₹10,00,000)
--   Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap Across All P2P Platforms
--   Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap Across All P2P Platforms
--   Paragraph 29: 36 Months Maximum Loan Tenure Cap
--   Paragraph 32: Board-approved policies & operational governance
--   Paragraph 34: Affirmative individual lender controls & dual-control segregation of duties
--
-- Scope Boundary: TOTAL FINANCIAL ISOLATION.
--   Zero real loans created, zero escrow movements, zero ledger entries.
--   Readiness evaluation and dual-control approval records only.
-- =============================================================================

-- 1. Create loan_formation_readiness_evaluations table
CREATE TABLE IF NOT EXISTS loan_formation_readiness_evaluations (
    id BIGSERIAL PRIMARY KEY,
    evaluation_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    loan_request_id UUID NOT NULL REFERENCES borrower_loan_requests(id) ON DELETE RESTRICT,
    marketplace_listing_id BIGINT REFERENCES marketplace_listings(id) ON DELETE SET NULL,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    -- Integer-Paise Financial Aggregates
    requested_principal_paise BIGINT NOT NULL CHECK (requested_principal_paise > 0),
    eligible_committed_paise BIGINT NOT NULL CHECK (eligible_committed_paise >= 0),
    remaining_principal_paise BIGINT NOT NULL CHECK (remaining_principal_paise >= 0),
    commitment_progress_bps INT NOT NULL CHECK (commitment_progress_bps >= 0),
    
    -- Participation Counts
    eligible_lender_count INT NOT NULL DEFAULT 0 CHECK (eligible_lender_count >= 0),
    eligible_commitment_count INT NOT NULL DEFAULT 0 CHECK (eligible_commitment_count >= 0),
    ineligible_commitment_count INT NOT NULL DEFAULT 0 CHECK (ineligible_commitment_count >= 0),
    
    -- Aggregation and Readiness Lifecycle State
    aggregation_state VARCHAR(64) NOT NULL CHECK (
        aggregation_state IN (
            'NO_COMMITMENTS',
            'PARTIALLY_COMMITTED',
            'FULLY_COMMITTED',
            'OVER_COMMITTED',
            'COMMITMENTS_INVALID',
            'COMMITMENTS_REQUIRE_REVALIDATION'
        )
    ),
    readiness_status VARCHAR(64) NOT NULL DEFAULT 'EVALUATING' CHECK (
        readiness_status IN (
            'EVALUATING',
            'FORMATION_READY',
            'FORMATION_BLOCKED',
            'REVOKED'
        )
    ),
    is_formation_ready BOOLEAN NOT NULL DEFAULT FALSE,
    
    -- Cryptographic Snapshot & Structured Reports
    readiness_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_hash VARCHAR(64) NOT NULL,
    blockers JSONB NOT NULL DEFAULT '[]'::jsonb,
    gate_results JSONB NOT NULL DEFAULT '[]'::jsonb,
    
    -- Dual-Control Maker Stage (Operations Maker Review)
    maker_user_id BIGINT REFERENCES auth_users(id),
    maker_recommendation VARCHAR(32) CHECK (
        maker_recommendation IS NULL OR maker_recommendation IN ('RECOMMEND_FORMATION', 'RECOMMEND_BLOCK')
    ),
    maker_notes TEXT,
    maker_submitted_at TIMESTAMP WITH TIME ZONE,
    
    -- Dual-Control Checker Stage (Independent Checker Decision)
    checker_user_id BIGINT REFERENCES auth_users(id),
    checker_decision VARCHAR(32) CHECK (
        checker_decision IS NULL OR checker_decision IN ('APPROVED', 'REJECTED', 'REVOKED')
    ),
    checker_notes TEXT,
    checker_decided_at TIMESTAMP WITH TIME ZONE,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    -- Dual-Control Invariant: Checker cannot be Maker
    CONSTRAINT chk_readiness_maker_checker CHECK (
        maker_user_id IS NULL OR checker_user_id IS NULL OR maker_user_id != checker_user_id
    )
);

-- 2. Create loan_formation_readiness_audit_events table
CREATE TABLE IF NOT EXISTS loan_formation_readiness_audit_events (
    id BIGSERIAL PRIMARY KEY,
    evaluation_id BIGINT NOT NULL REFERENCES loan_formation_readiness_evaluations(id) ON DELETE CASCADE,
    evaluation_uuid UUID NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    actor_user_id BIGINT REFERENCES auth_users(id),
    actor_role VARCHAR(64) NOT NULL,
    from_status VARCHAR(64),
    to_status VARCHAR(64) NOT NULL,
    notes TEXT,
    snapshot_hash VARCHAR(64),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Query Performance and Audit Indexes
CREATE INDEX IF NOT EXISTS idx_readiness_loan_request
    ON loan_formation_readiness_evaluations(loan_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_readiness_status
    ON loan_formation_readiness_evaluations(readiness_status);

CREATE INDEX IF NOT EXISTS idx_readiness_borrower
    ON loan_formation_readiness_evaluations(borrower_id);

CREATE INDEX IF NOT EXISTS idx_readiness_listing
    ON loan_formation_readiness_evaluations(marketplace_listing_id);

CREATE INDEX IF NOT EXISTS idx_readiness_events_eval_id
    ON loan_formation_readiness_audit_events(evaluation_id, created_at ASC);
