-- =============================================================================
-- Migration 056: loan closure and no-dues certificate (NOC) for disbursed P2P loans
-- A loan whose every instalment is paid is closed through maker-checker: an operations maker
-- requests closure with their own note; a different checker approves it, which marks the
-- repayment schedule COMPLETED and issues the no-dues certificate number. Both notes are the
-- reviewers' own words (never system text). Additive only: no existing table changes.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_loan_closures (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL UNIQUE REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING_CHECKER', 'CLOSED', 'REJECTED')),
    closure_type VARCHAR(20) NOT NULL DEFAULT 'NORMAL_MATURITY' CHECK (closure_type IN ('NORMAL_MATURITY')),
    maker_user_id BIGINT NOT NULL,
    maker_notes TEXT NOT NULL CHECK (length(btrim(maker_notes)) >= 10),
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checker_user_id BIGINT,
    checker_notes TEXT,
    decided_at TIMESTAMP WITH TIME ZONE,
    noc_number VARCHAR(48) UNIQUE,
    noc_issued_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_p2p_closure_decided CHECK (
        status = 'PENDING_CHECKER'
        OR (checker_user_id IS NOT NULL AND decided_at IS NOT NULL AND length(btrim(COALESCE(checker_notes, ''))) >= 10)
    ),
    CONSTRAINT chk_p2p_closure_noc CHECK (status <> 'CLOSED' OR (noc_number IS NOT NULL AND noc_issued_at IS NOT NULL)),
    CONSTRAINT chk_p2p_closure_sod CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id)
);

CREATE INDEX IF NOT EXISTS idx_p2p_loan_closures_status ON p2p_loan_closures (status);
