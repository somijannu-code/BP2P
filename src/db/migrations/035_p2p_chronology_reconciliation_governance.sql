-- =============================================================================
-- Migration 035: P2P Chronology Reconciliation Governance & Evidence Case System
-- Phase 26.1.3.2: Maker-Checker Dual Control & Event-Specific Evidence Binding
--
-- Objectives:
--   1. Create p2p_chronology_reconciliation_cases to govern manual reconciliation cases
--      with independent Maker submission and Checker approval.
--   2. Create p2p_chronology_reconciliation_events to bind event-by-event verified
--      sequence, evidence references, and evidence source types.
--   3. Add reconciliation_case_id foreign key to p2p_simulated_payment_reversals.
--   4. Add mapping_hash and case_version to enforce invalidation on evidence/mapping drift.
--   5. Add database check constraints for Maker-Checker separation and single-use execution.
--   6. Add tamper-detection invalidation trigger on reconciliation events.
-- =============================================================================

-- 1. Create p2p_chronology_reconciliation_cases
CREATE TABLE IF NOT EXISTS p2p_chronology_reconciliation_cases (
    id BIGSERIAL PRIMARY KEY,
    case_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    installment_id BIGINT NOT NULL REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (
        status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'INVALIDATED', 'SUPERSEDED', 'EXECUTED')
    ),
    reconciliation_reason TEXT NOT NULL,
    mapping_hash VARCHAR(64) NOT NULL,
    case_version INT NOT NULL DEFAULT 1,
    
    -- Maker (Submitter) Audit
    submitted_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    submitted_by_role VARCHAR(64) NOT NULL,
    submitted_at TIMESTAMP WITH TIME ZONE,
    
    -- Checker (Reviewer) Dual Control Audit
    reviewed_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    reviewed_by_role VARCHAR(64),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    review_notes TEXT,
    rejection_reason TEXT,
    
    -- Execution Nonce / Single-Use Binding
    executed_at TIMESTAMP WITH TIME ZONE,
    reversal_execution_id BIGINT,
    
    -- Invalidation tracking
    invalidated_at TIMESTAMP WITH TIME ZONE,
    invalidation_reason TEXT,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- INVARIANT 1: Maker-Checker Dual Control Separation of Duties
    CONSTRAINT chk_maker_checker_distinct 
        CHECK (reviewed_by_user_id IS NULL OR submitted_by_user_id <> reviewed_by_user_id),

    -- INVARIANT 2: Checker Attribution Required on Approved/Executed Cases
    CONSTRAINT chk_checker_attribution_required
        CHECK (status NOT IN ('APPROVED', 'EXECUTED') OR (reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_p2p_recon_cases_installment ON p2p_chronology_reconciliation_cases(installment_id);
CREATE INDEX IF NOT EXISTS idx_p2p_recon_cases_agreement ON p2p_chronology_reconciliation_cases(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_recon_cases_status ON p2p_chronology_reconciliation_cases(status);

-- 2. Create p2p_chronology_reconciliation_events (Event-by-Event Evidence Binding)
CREATE TABLE IF NOT EXISTS p2p_chronology_reconciliation_events (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES p2p_chronology_reconciliation_cases(id) ON DELETE CASCADE,
    payment_event_id BIGINT NOT NULL REFERENCES p2p_simulated_payment_events(id) ON DELETE RESTRICT,
    reconstructed_sequence_number INT NOT NULL,
    proposed_sequence_number INT NOT NULL CHECK (proposed_sequence_number > 0),
    evidence_reference VARCHAR(128) NOT NULL,
    evidence_sha256 VARCHAR(64) NOT NULL,
    evidence_source_type VARCHAR(64) NOT NULL CHECK (
        evidence_source_type IN (
            'BANK_STATEMENT_CREDIT',
            'ESCROW_UTR_CONFIRMATION',
            'TREASURY_SWIFT_ADVICE',
            'PAYMENT_GATEWAY_SETTLEMENT_RECORD'
        )
    ),
    evidence_submission_timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    evidence_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT uq_p2p_recon_event_case_payment UNIQUE (case_id, payment_event_id),
    CONSTRAINT uq_p2p_recon_event_case_seq UNIQUE (case_id, proposed_sequence_number)
);

CREATE INDEX IF NOT EXISTS idx_p2p_recon_events_case_id ON p2p_chronology_reconciliation_events(case_id);
CREATE INDEX IF NOT EXISTS idx_p2p_recon_events_payment_id ON p2p_chronology_reconciliation_events(payment_event_id);

-- 3. Add reconciliation_case_id to p2p_simulated_payment_reversals
ALTER TABLE p2p_simulated_payment_reversals
ADD COLUMN IF NOT EXISTS reconciliation_case_id BIGINT REFERENCES p2p_chronology_reconciliation_cases(id) ON DELETE RESTRICT;

-- 4. Database Invalidation Trigger on Event/Evidence Mutation
CREATE OR REPLACE FUNCTION trg_reconciliation_events_invalidation_guard()
RETURNS TRIGGER AS $$
DECLARE
    v_case_id BIGINT;
    v_status VARCHAR(32);
BEGIN
    v_case_id := COALESCE(NEW.case_id, OLD.case_id);

    SELECT status INTO v_status 
    FROM p2p_chronology_reconciliation_cases 
    WHERE id = v_case_id;

    -- Mutation of EXECUTED cases is strictly forbidden
    IF v_status = 'EXECUTED' THEN
        RAISE EXCEPTION 'CANNOT_MUTATE_EXECUTED_CASE: Immutability violation on case %', v_case_id;
    END IF;

    -- Mutation of APPROVED cases immediately triggers INVALIDATED status
    IF v_status = 'APPROVED' THEN
        UPDATE p2p_chronology_reconciliation_cases
        SET 
            status = 'INVALIDATED',
            invalidation_reason = 'AUTOMATIC_INVALIDATION: Underlying sequence/evidence was mutated after approval.',
            invalidated_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP,
            case_version = case_version + 1
        WHERE id = v_case_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_recon_event_tamper ON p2p_chronology_reconciliation_events;
CREATE TRIGGER trg_p2p_recon_event_tamper
AFTER INSERT OR UPDATE OR DELETE ON p2p_chronology_reconciliation_events
FOR EACH ROW EXECUTE FUNCTION trg_reconciliation_events_invalidation_guard();

-- 5. Table and Column Comments
COMMENT ON TABLE p2p_chronology_reconciliation_cases IS 
'Maker-Checker dual control governance cases for resolving historical payment chronology ambiguity.';

COMMENT ON TABLE p2p_chronology_reconciliation_events IS 
'Event-by-event external settlement evidence and sequence mapping for chronology reconciliation.';
