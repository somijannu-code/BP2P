-- =============================================================================
-- Migration 036: P2P Evidence Authenticity & Transactional Approval Safety
-- Phase 26.1.3.3: Event-Specific Evidence Verification, Ledger Versioning & Anti-Race Invariants
--
-- Objectives:
--   1. Add monotonic ledger_version to p2p_repayment_installments to replace
--      flawed timestamp-based approval freshness checks (created_at <= reviewed_at).
--   2. Add approved_installment_version, approved_event_set_hash, and
--      evidence_verification_summary to p2p_chronology_reconciliation_cases.
--   3. Add genuine evidence verification fields to p2p_chronology_reconciliation_events:
--      evidence_verification_status, evidence_document_uri, evidence_raw_bytes_sha256,
--      verified_by_user_id, verified_at, verification_reason, is_reference_only, evidence_version.
--   4. Enforce strict database constraints:
--      - chk_p2p_recon_event_verif_status: PENDING_VERIFICATION, VERIFIED, REJECTED, REFERENCE_ONLY
--      - chk_event_verified_attribution: verified events must have verifier ID, timestamp, and substantive reason
--   5. Strengthen automated tamper detection trigger to protect post-approval evidence states.
-- =============================================================================

-- 1. Monotonic ledger_version on p2p_repayment_installments
ALTER TABLE p2p_repayment_installments
ADD COLUMN IF NOT EXISTS ledger_version INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_p2p_installments_ledger_ver 
ON p2p_repayment_installments(id, ledger_version);

COMMENT ON COLUMN p2p_repayment_installments.ledger_version IS 
'Monotonic transaction version counter incremented on every payment, reversal, or balance mutation to enforce transactional approval freshness.';

-- 2. Transactional Approval Snapshot on p2p_chronology_reconciliation_cases
ALTER TABLE p2p_chronology_reconciliation_cases
ADD COLUMN IF NOT EXISTS approved_installment_version INT,
ADD COLUMN IF NOT EXISTS approved_event_set_hash VARCHAR(64),
ADD COLUMN IF NOT EXISTS evidence_verification_summary JSONB;

COMMENT ON COLUMN p2p_chronology_reconciliation_cases.approved_installment_version IS 
'Exact ledger_version of the parent installment at the time Checker approved the reconciliation case.';

COMMENT ON COLUMN p2p_chronology_reconciliation_cases.approved_event_set_hash IS 
'SHA-256 digest over the complete set of active payment event IDs and sequences reviewed and frozen at Checker approval.';

-- 3. Genuine Evidence Verification on p2p_chronology_reconciliation_events
ALTER TABLE p2p_chronology_reconciliation_events
ADD COLUMN IF NOT EXISTS evidence_verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_VERIFICATION',
ADD COLUMN IF NOT EXISTS evidence_document_uri VARCHAR(512),
ADD COLUMN IF NOT EXISTS evidence_raw_bytes_sha256 VARCHAR(64),
ADD COLUMN IF NOT EXISTS verified_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
ADD COLUMN IF NOT EXISTS verified_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN IF NOT EXISTS verification_reason TEXT,
ADD COLUMN IF NOT EXISTS is_reference_only BOOLEAN NOT NULL DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS evidence_version INT NOT NULL DEFAULT 1;

-- Verification status domain constraint
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'p2p_chronology_reconciliation_events' 
          AND constraint_name = 'chk_p2p_recon_event_verif_status'
    ) THEN
        ALTER TABLE p2p_chronology_reconciliation_events
        ADD CONSTRAINT chk_p2p_recon_event_verif_status CHECK (
            evidence_verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'REFERENCE_ONLY')
        );
    END IF;
END $$;

-- Verifier attribution constraint on verified events
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'p2p_chronology_reconciliation_events' 
          AND constraint_name = 'chk_event_verified_attribution'
    ) THEN
        ALTER TABLE p2p_chronology_reconciliation_events
        ADD CONSTRAINT chk_event_verified_attribution CHECK (
            evidence_verification_status <> 'VERIFIED' OR (
                verified_by_user_id IS NOT NULL AND 
                verified_at IS NOT NULL AND 
                verification_reason IS NOT NULL AND
                is_reference_only = FALSE
            )
        );
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_p2p_recon_events_verif_status 
ON p2p_chronology_reconciliation_events(case_id, evidence_verification_status);

-- 4. Update Invalidation Trigger on Event/Evidence Mutation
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
            invalidation_reason = 'AUTOMATIC_INVALIDATION: Underlying sequence, evidence, or verification state was mutated after approval.',
            invalidated_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP,
            case_version = case_version + 1
        WHERE id = v_case_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. Comments
COMMENT ON COLUMN p2p_chronology_reconciliation_events.evidence_verification_status IS 
'Lifecycle verification state of evidence: PENDING_VERIFICATION, VERIFIED, REJECTED, or REFERENCE_ONLY.';

COMMENT ON COLUMN p2p_chronology_reconciliation_events.is_reference_only IS 
'True if evidence is an external unverified reference without accessible raw byte content. Reference-only evidence cannot independently authorize reversal.';
