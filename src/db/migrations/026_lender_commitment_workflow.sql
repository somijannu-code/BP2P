-- =============================================================================
-- Migration 026: Lender Commitment & Individual Investment Workflow Foundation
-- Phase 22: Model A Manual Marketplace & Explicit Individual Lender Selection
--
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--   Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap Across All P2P Platforms
--                 (CA Net-Worth Certificate required beyond ₹10,00,000 certifying net worth >= ₹50,00,000)
--   Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap Across All P2P Platforms
--   Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap Across All P2P Platforms
--   Paragraph 29: 36 Months Maximum Loan Tenure Cap
--   Paragraph 34: Explicit Individual Lender Approval (Model A - Prohibits Automatic Pooling / Auto-Invest)
--   Paragraph 46: Mandatory Statutory Risk Disclosures to Lenders Prior to Commitment
--
-- Scope Boundary: TOTAL FINANCIAL ISOLATION.
--   Zero real loans created, zero escrow movements, zero ledger entries.
--   Sandbox commitment records only.
-- =============================================================================

-- 1. Create lender_commitments table
CREATE TABLE IF NOT EXISTS lender_commitments (
    id BIGSERIAL PRIMARY KEY,
    commitment_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    marketplace_listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
    borrower_loan_request_id UUID REFERENCES borrower_loan_requests(id) ON DELETE RESTRICT,
    
    -- Financial Parameters (Integer-Paise BigInt)
    commitment_amount_paise BIGINT NOT NULL CHECK (
        commitment_amount_paise > 0 AND commitment_amount_paise <= 5000000
    ), -- Statutory single-borrower cap: max ₹50,000 (5,000,000 paise)
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    
    -- Lifecycle State Machine
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (
        status IN (
            'DRAFT',
            'PENDING_CONFIRMATION',
            'COMMITTED',
            'WITHDRAWN',
            'CANCELLED',
            'EXPIRED',
            'CLOSED'
        )
    ),
    
    -- Idempotency and Deduplication
    idempotency_key VARCHAR(128) UNIQUE,
    
    -- Snapshots & Immutable Context
    terms_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    exposure_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    
    -- Consent & Regulatory Attestation
    consent_timestamp TIMESTAMP WITH TIME ZONE,
    consent_hash VARCHAR(64),
    statutory_declarations_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    ca_certificate_verified BOOLEAN NOT NULL DEFAULT FALSE,
    
    -- Reasons and Timestamps
    cancellation_reason TEXT,
    withdrawn_reason TEXT,
    withdrawn_at TIMESTAMP WITH TIME ZONE,
    committed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Create lender_commitment_lifecycle_events table (Audit Ledger)
CREATE TABLE IF NOT EXISTS lender_commitment_lifecycle_events (
    id BIGSERIAL PRIMARY KEY,
    commitment_id BIGINT NOT NULL REFERENCES lender_commitments(id) ON DELETE CASCADE,
    commitment_uuid UUID NOT NULL,
    from_status VARCHAR(32),
    to_status VARCHAR(32) NOT NULL,
    actor_user_id BIGINT REFERENCES auth_users(id),
    actor_role VARCHAR(64) NOT NULL,
    event_reason VARCHAR(255) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Partial unique index to enforce exactly one active commitment per lender per listing
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_commitment_per_lender_listing
    ON lender_commitments(lender_id, marketplace_listing_id)
    WHERE status IN ('PENDING_CONFIRMATION', 'COMMITTED');

-- 4. Query Performance Indexes
CREATE INDEX IF NOT EXISTS idx_commitments_lender_status
    ON lender_commitments(lender_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commitments_auth_user
    ON lender_commitments(auth_user_id, status);

CREATE INDEX IF NOT EXISTS idx_commitments_listing_status
    ON lender_commitments(marketplace_listing_id, status);

CREATE INDEX IF NOT EXISTS idx_commitments_loan_request
    ON lender_commitments(borrower_loan_request_id);

CREATE INDEX IF NOT EXISTS idx_commitment_events_cid
    ON lender_commitment_lifecycle_events(commitment_id, created_at ASC);
