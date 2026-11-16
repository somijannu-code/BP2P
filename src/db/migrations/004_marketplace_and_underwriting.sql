-- =============================================================================
-- Migration 004: Loan Origination, Underwriting & Manual P2P Marketplace (Model A)
-- Phase: Phase 4
-- Currency Standard: All monetary amounts in BIGINT integer PAISE (1 INR = 100 Paise)
-- Statutory Invariants: ₹50,000 single-borrower cap, ₹10L/₹50L aggregate lender caps,
--                       Explicit lender affirmative consent per investment.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Expand Core Constraints & Columns
-- -----------------------------------------------------------------------------
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS underwritten_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE loan_applications DROP CONSTRAINT IF EXISTS loan_applications_status_check;
ALTER TABLE loan_applications ADD CONSTRAINT loan_applications_status_check
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'UNDERWRITING', 'IN_UNDERWRITING', 'APPROVED', 'REJECTED', 'LISTED', 'FULLY_FUNDED', 'CANCELLED'));

ALTER TABLE loans DROP CONSTRAINT IF EXISTS loans_status_check;
ALTER TABLE loans ADD CONSTRAINT loans_status_check
    CHECK (status IN ('APPROVED_FOR_LISTING', 'LISTED', 'FUNDING_IN_PROGRESS', 'FULLY_FUNDED', 'COOLING_OFF', 'DISBURSED', 'ACTIVE', 'DELINQUENT_SMA', 'NPA', 'CLOSED', 'CANCELLED'));

ALTER TABLE loans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- -----------------------------------------------------------------------------
-- 1. Underwriting Rule Sets Catalog
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS underwriting_rule_sets (
    id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    version INT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    min_score INT NOT NULL DEFAULT 600,
    max_foir_bps INT NOT NULL DEFAULT 5500, -- 55.00% FOIR
    rules_config TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 2. Underwriting Evaluations
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS underwriting_evaluations (
    id BIGSERIAL PRIMARY KEY,
    evaluation_uuid VARCHAR(36) NOT NULL UNIQUE,
    application_id BIGINT NOT NULL REFERENCES loan_applications(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    rule_set_id VARCHAR(50) NOT NULL REFERENCES underwriting_rule_sets(id) ON DELETE RESTRICT,
    bureau_score_points INT NOT NULL CHECK (bureau_score_points >= 0 AND bureau_score_points <= 300),
    leverage_foir_points INT NOT NULL CHECK (leverage_foir_points >= 0 AND leverage_foir_points <= 250),
    cashflow_banking_points INT NOT NULL CHECK (cashflow_banking_points >= 0 AND cashflow_banking_points <= 200),
    employment_vintage_points INT NOT NULL CHECK (employment_vintage_points >= 0 AND employment_vintage_points <= 150),
    identity_fraud_points INT NOT NULL CHECK (identity_fraud_points >= 0 AND identity_fraud_points <= 100),
    total_credit_score INT NOT NULL CHECK (total_credit_score >= 0 AND total_credit_score <= 1000),
    calculated_foir_bps INT NOT NULL CHECK (calculated_foir_bps >= 0),
    assigned_risk_grade VARCHAR(10) NOT NULL CHECK (assigned_risk_grade IN ('GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D', 'REJECT')),
    recommended_interest_rate_bps INT NOT NULL CHECK (recommended_interest_rate_bps >= 0),
    knockout_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    knockout_codes TEXT,
    decision VARCHAR(20) NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED', 'MANUAL_REVIEW', 'INCOMPLETE', 'ON_HOLD')),
    adverse_reasons TEXT,
    input_snapshot_json TEXT NOT NULL,
    evaluated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_underwriting_app ON underwriting_evaluations(application_id);
CREATE INDEX IF NOT EXISTS idx_underwriting_decision ON underwriting_evaluations(decision);

-- -----------------------------------------------------------------------------
-- 3. Underwriting Decision History
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS underwriting_decision_history (
    id BIGSERIAL PRIMARY KEY,
    evaluation_id BIGINT NOT NULL REFERENCES underwriting_evaluations(id) ON DELETE RESTRICT,
    application_id BIGINT NOT NULL REFERENCES loan_applications(id) ON DELETE RESTRICT,
    previous_status VARCHAR(30) NOT NULL,
    new_status VARCHAR(30) NOT NULL,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('RULE_ENGINE', 'CREDIT_ANALYST', 'CREDIT_MANAGER', 'ADMIN')),
    actor_id VARCHAR(50) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 4. Manual Review Tasks (Maker-Checker Queue)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS manual_review_tasks (
    id BIGSERIAL PRIMARY KEY,
    application_id BIGINT NOT NULL REFERENCES loan_applications(id) ON DELETE RESTRICT,
    evaluation_id BIGINT NOT NULL REFERENCES underwriting_evaluations(id) ON DELETE RESTRICT,
    trigger_reason VARCHAR(100) NOT NULL,
    assigned_to VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'INFO_REQUESTED')),
    credit_analyst_notes TEXT,
    manager_override_notes TEXT,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_manual_review_status ON manual_review_tasks(status);

-- -----------------------------------------------------------------------------
-- 5. Marketplace Listings (Model A: Manual Discovery)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS marketplace_listings (
    id BIGSERIAL PRIMARY KEY,
    listing_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    application_id BIGINT NOT NULL REFERENCES loan_applications(id) ON DELETE RESTRICT,
    anonymized_borrower_code VARCHAR(20) NOT NULL,
    borrower_city_tier VARCHAR(20) NOT NULL DEFAULT 'TIER_1',
    borrower_industry VARCHAR(50) NOT NULL DEFAULT 'Technology & IT',
    borrower_income_bracket VARCHAR(50) NOT NULL DEFAULT '₹75,000 - ₹1,00,000',
    risk_grade VARCHAR(10) NOT NULL CHECK (risk_grade IN ('GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D')),
    credit_score INT NOT NULL CHECK (credit_score >= 300 AND credit_score <= 1000),
    target_principal_paise BIGINT NOT NULL CHECK (target_principal_paise > 0 AND target_principal_paise <= 5000000),
    funded_principal_paise BIGINT NOT NULL DEFAULT 0 CHECK (funded_principal_paise >= 0 AND funded_principal_paise <= target_principal_paise),
    remaining_principal_paise BIGINT NOT NULL CHECK (remaining_principal_paise >= 0),
    tenure_months INT NOT NULL CHECK (tenure_months > 0 AND tenure_months <= 36),
    interest_rate_bps INT NOT NULL CHECK (interest_rate_bps > 0),
    apr_bps INT NOT NULL CHECK (apr_bps >= interest_rate_bps),
    min_investment_slice_paise BIGINT NOT NULL DEFAULT 50000 CHECK (min_investment_slice_paise >= 10000),
    max_investment_slice_paise BIGINT NOT NULL DEFAULT 5000000 CHECK (max_investment_slice_paise <= 5000000),
    status VARCHAR(25) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'PENDING_REVIEW', 'APPROVED_FOR_LISTING', 'ACTIVE', 'PAUSED', 'FUNDING_IN_PROGRESS', 'FULLY_FUNDED', 'FUNDING_EXPIRED', 'CANCELLED', 'CLOSED')),
    published_at TIMESTAMP WITH TIME ZONE,
    published_by VARCHAR(50),
    expires_at TIMESTAMP WITH TIME ZONE,
    fully_funded_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_marketplace_status ON marketplace_listings(status);
CREATE INDEX IF NOT EXISTS idx_marketplace_risk_grade ON marketplace_listings(risk_grade);

-- -----------------------------------------------------------------------------
-- 6. Listing State History
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS listing_state_history (
    id BIGSERIAL PRIMARY KEY,
    listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
    previous_status VARCHAR(25) NOT NULL,
    new_status VARCHAR(25) NOT NULL,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('ADMIN', 'OPERATIONS', 'SYSTEM_CRON')),
    actor_id VARCHAR(50) NOT NULL,
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 7. Lender Investment Previews
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lender_investment_previews (
    id BIGSERIAL PRIMARY KEY,
    preview_uuid VARCHAR(36) NOT NULL UNIQUE,
    listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    proposed_amount_paise BIGINT NOT NULL CHECK (proposed_amount_paise > 0 AND proposed_amount_paise <= 5000000),
    indicative_net_irr_bps INT NOT NULL,
    estimated_monthly_payout_paise BIGINT NOT NULL,
    disclosures_version VARCHAR(20) NOT NULL DEFAULT 'DISC_2025_V1',
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 8. Lender Consent Records (Model A Affirmative Consent Trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lender_consent_records (
    id BIGSERIAL PRIMARY KEY,
    consent_uuid VARCHAR(36) NOT NULL UNIQUE,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
    allocation_id BIGINT REFERENCES loan_allocations(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 5000000),
    disclosures_version VARCHAR(20) NOT NULL,
    terms_version VARCHAR(20) NOT NULL,
    kfs_hash VARCHAR(64) NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    user_agent TEXT NOT NULL,
    explicit_affirmative_click BOOLEAN NOT NULL DEFAULT TRUE CHECK (explicit_affirmative_click = TRUE),
    consent_timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consent_lender_listing ON lender_consent_records(lender_id, listing_id);

-- -----------------------------------------------------------------------------
-- 9. In-App Notifications
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS in_app_notifications (
    id BIGSERIAL PRIMARY KEY,
    recipient_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    title VARCHAR(150) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(30) NOT NULL CHECK (category IN ('APPLICATION', 'UNDERWRITING', 'MARKETPLACE', 'INVESTMENT', 'COMPLIANCE')),
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    action_url VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON in_app_notifications(recipient_id, is_read);
