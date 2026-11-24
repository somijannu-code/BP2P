-- =============================================================================
-- Migration 029: Participant Due Diligence, KYC & Board-Approved Eligibility Enforcement
-- Phase 24: Comprehensive Due Diligence Architecture & Fail-Closed Eligibility Gates
--
-- Regulatory Baseline:
--   - RBI Master Direction – NBFC-P2P Directions, 2025:
--       Paragraph 23(1): Mandatory Due Diligence of All Participants (Borrowers and Lenders)
--       Paragraph 4(11): Applicability of RBI KYC Master Direction, 2016 (Customer Due Diligence)
--       Paragraph 32(1): Board-Approved Participant Eligibility Criteria (Distinct from statutory caps)
--       Paragraph 32(3): Board-Approved Transparent Matching & Mapping Policy
--       Paragraph 26: Lender Aggregate Cap (₹10L without CA cert, ₹50L with CA cert)
--       Paragraph 27: Borrower Aggregate Cap (₹10L across all platforms)
--       Paragraph 28: Single Lender-to-Same-Borrower Cap (₹50,000)
--       Paragraph 29: Maximum Permissible Loan Tenure (36 Months)
--       Paragraph 34: Affirmative Lender Consent & Loan Disbursement Prerequisites
--
-- Invariants:
--   - Eliminates status-only trust model (participants.status = 'ACTIVE' alone is insufficient).
--   - Inspects authoritative underlying records: customer_onboarding_applications, verification_cases,
--     identity_records, bank_accounts, borrower_profiles, and lender_ca_certifications.
--   - Fail-closed decision model with explicit outcomes and versioned Board policies.
-- =============================================================================

-- 1. Create participant_eligibility_policies table (Versioned Board-Approved Policy Engine)
CREATE TABLE IF NOT EXISTS participant_eligibility_policies (
    id BIGSERIAL PRIMARY KEY,
    policy_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    policy_version VARCHAR(32) NOT NULL UNIQUE,
    policy_name VARCHAR(128) NOT NULL,
    borrower_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    lender_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    board_approval_reference VARCHAR(64) NOT NULL,
    board_approval_date DATE NOT NULL,
    effective_from TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_to TIMESTAMP WITH TIME ZONE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    maker_user_id BIGINT REFERENCES auth_users(id),
    checker_user_id BIGINT REFERENCES auth_users(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_policy_maker_checker CHECK (
        maker_user_id IS NULL OR checker_user_id IS NULL OR maker_user_id != checker_user_id
    )
);

-- Partial unique index ensuring exactly one policy is active at any time
CREATE UNIQUE INDEX IF NOT EXISTS idx_policy_single_active
    ON participant_eligibility_policies(is_active)
    WHERE is_active = TRUE;

-- 2. Create participant_eligibility_decisions table (Authoritative Decision Audit Record)
CREATE TABLE IF NOT EXISTS participant_eligibility_decisions (
    id BIGSERIAL PRIMARY KEY,
    decision_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    participant_role VARCHAR(32) NOT NULL CHECK (
        participant_role IN ('BORROWER', 'INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER')
    ),
    action_context VARCHAR(64) NOT NULL CHECK (
        action_context IN (
            'LOAN_APPLICATION_SUBMISSION',
            'MARKETPLACE_LISTING',
            'COMMITMENT_CREATION',
            'COMMITMENT_CONFIRMATION',
            'LOAN_FORMATION_READINESS',
            'GENERAL_ELIGIBILITY'
        )
    ),
    decision_outcome VARCHAR(32) NOT NULL CHECK (
        decision_outcome IN (
            'ELIGIBLE',
            'INELIGIBLE',
            'PENDING_VERIFICATION',
            'MANUAL_REVIEW_REQUIRED',
            'VERIFICATION_EXPIRED',
            'VERIFICATION_REVOKED',
            'RESTRICTED',
            'INSUFFICIENT_EVIDENCE'
        )
    ),
    is_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    policy_version VARCHAR(32) NOT NULL REFERENCES participant_eligibility_policies(policy_version),
    is_latest BOOLEAN NOT NULL DEFAULT TRUE,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    revocation_reason TEXT,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revoked_by_user_id BIGINT REFERENCES auth_users(id),
    evidence_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    rule_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb,
    reason_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    blockers JSONB NOT NULL DEFAULT '[]'::jsonb,
    evaluated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE,
    audit_correlation_id UUID NOT NULL DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_decision_eligibility_alignment CHECK (
        (is_eligible = TRUE AND decision_outcome = 'ELIGIBLE') OR
        (is_eligible = FALSE AND decision_outcome != 'ELIGIBLE')
    ),
    CONSTRAINT chk_decision_revocation_consistency CHECK (
        (is_revoked = FALSE AND revoked_at IS NULL AND revoked_by_user_id IS NULL) OR
        (is_revoked = TRUE AND revoked_at IS NOT NULL)
    )
);

-- Partial unique index ensuring exactly one latest decision per participant per action context
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_latest_participant_decision
    ON participant_eligibility_decisions(participant_id, action_context)
    WHERE is_latest = TRUE;

-- 3. Create participant_eligibility_audit_events table (Immutable Append-Only Log)
CREATE TABLE IF NOT EXISTS participant_eligibility_audit_events (
    id BIGSERIAL PRIMARY KEY,
    event_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    decision_id BIGINT REFERENCES participant_eligibility_decisions(id) ON DELETE CASCADE,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    event_type VARCHAR(64) NOT NULL CHECK (
        event_type IN (
            'ELIGIBILITY_EVALUATED',
            'ELIGIBILITY_INVALIDATED',
            'ELIGIBILITY_REVOKED',
            'PARTICIPANT_SUSPENDED',
            'PARTICIPANT_RESTORED',
            'POLICY_VERSION_ACTIVATED',
            'MANUAL_OVERRIDE_RECORDED'
        )
    ),
    actor_user_id BIGINT REFERENCES auth_users(id),
    actor_role VARCHAR(64) NOT NULL,
    from_outcome VARCHAR(32),
    to_outcome VARCHAR(32) NOT NULL,
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Database-Level Immutability for Participant Eligibility Audit Events
CREATE OR REPLACE FUNCTION prevent_eligibility_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    -- Allow cascade deletions initiated from parent tables (e.g. participant deletion)
    IF pg_trigger_depth() > 1 THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited on participant_eligibility_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_eligibility_audit_events_immutability ON participant_eligibility_audit_events;

CREATE TRIGGER trg_eligibility_audit_events_immutability
BEFORE UPDATE OR DELETE ON participant_eligibility_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_eligibility_audit_events_mutation();

-- 5. Query Performance, Lookup & Row-Locking Indexes
CREATE INDEX IF NOT EXISTS idx_eligibility_participant_action
    ON participant_eligibility_decisions(participant_id, action_context, is_latest);

CREATE INDEX IF NOT EXISTS idx_eligibility_decision_outcome
    ON participant_eligibility_decisions(decision_outcome);

CREATE INDEX IF NOT EXISTS idx_eligibility_policy_version
    ON participant_eligibility_decisions(policy_version);

CREATE INDEX IF NOT EXISTS idx_eligibility_audit_participant
    ON participant_eligibility_audit_events(participant_id, created_at DESC);

-- 6. Seed Initial Board-Approved Policy Version (BANKSCART_POLICY_2025_V1)
INSERT INTO participant_eligibility_policies (
    policy_version,
    policy_name,
    borrower_rules,
    lender_rules,
    board_approval_reference,
    board_approval_date,
    is_active
) VALUES (
    'BANKSCART_POLICY_2025_V1',
    'Bankscart Board-Approved Participant Eligibility & Risk Governance Policy 2025 (v1.0)',
    '{
        "min_age_years": 21,
        "allowed_employment_types": ["SALARIED", "SELF_EMPLOYED_PROFESSIONAL", "BUSINESS_OWNER"],
        "min_verified_monthly_income_paise": 1500000,
        "max_foir_bps": 6500,
        "min_bureau_score": 620,
        "require_onboarding_verified": true,
        "require_pan_verified": true,
        "require_bank_account_verified": true,
        "require_statutory_exposure_declaration": true
    }'::jsonb,
    '{
        "min_age_years": 18,
        "require_onboarding_verified": true,
        "require_pan_verified": true,
        "require_bank_account_verified": true,
        "require_statutory_exposure_compliance": true,
        "require_ca_net_worth_above_ten_lakhs": true
    }'::jsonb,
    'BOARD_RESOLUTION_2025_03_15_P2P_ELIGIBILITY',
    '2025-03-15',
    TRUE
) ON CONFLICT (policy_version) DO NOTHING;
