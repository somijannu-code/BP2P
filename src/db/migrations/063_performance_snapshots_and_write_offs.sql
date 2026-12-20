-- =============================================================================
-- Migration 063: month-end portfolio snapshots and loan write-offs (Phase 74)
-- Additive only. Nothing is dropped; one CHECK constraint is replaced with a wider version.
--
-- 1. p2p_portfolio_snapshots: the public portfolio-performance figures as published at each month
--    end (RBI NBFC-P2P directions: monthly portfolio performance). Stored once per month by the
--    PORTFOLIO_SNAPSHOT job and never rewritten, so published history does not change afterwards.
-- 2. p2p_loan_write_offs + p2p_write_off_lender_losses: maker-checker write-off of a non-performing
--    loan (more than 90 days past due). Records each lender's principal and interest loss, pro rata
--    to the principal they disbursed. A write-off moves no money: lenders bear the loss, the
--    borrower still owes the amount, and any later recovery is recorded and paid out as usual.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_portfolio_snapshots (
    id BIGSERIAL PRIMARY KEY,
    as_on DATE NOT NULL UNIQUE,
    period_month CHAR(7) NOT NULL CHECK (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
    snapshot JSONB NOT NULL,
    computed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    computed_by VARCHAR(128)
);

CREATE TABLE IF NOT EXISTS p2p_loan_write_offs (
    id BIGSERIAL PRIMARY KEY,
    write_off_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING_CHECKER', 'WRITTEN_OFF', 'REJECTED')),
    dpd_at_proposal INT NOT NULL CHECK (dpd_at_proposal > 90),
    principal_paise BIGINT NOT NULL CHECK (principal_paise >= 0),
    interest_paise BIGINT NOT NULL CHECK (interest_paise >= 0),
    plan_hash VARCHAR(64) NOT NULL,
    maker_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    maker_notes TEXT NOT NULL CHECK (length(btrim(maker_notes)) >= 10),
    proposed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    checker_notes TEXT,
    decided_at TIMESTAMP WITH TIME ZONE,
    written_off_on DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_write_off_sod CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id),
    CONSTRAINT chk_write_off_decided CHECK (
        status = 'PENDING_CHECKER'
        OR (checker_user_id IS NOT NULL AND decided_at IS NOT NULL AND length(btrim(COALESCE(checker_notes, ''))) >= 10)
    ),
    CONSTRAINT chk_write_off_date CHECK (status <> 'WRITTEN_OFF' OR written_off_on IS NOT NULL),
    CONSTRAINT chk_write_off_amount CHECK (principal_paise + interest_paise > 0)
);
-- At most one write-off waiting for a checker or done, per loan.
CREATE UNIQUE INDEX IF NOT EXISTS uq_write_off_open_per_loan
    ON p2p_loan_write_offs (agreement_id) WHERE status IN ('PENDING_CHECKER', 'WRITTEN_OFF');

CREATE TABLE IF NOT EXISTS p2p_write_off_lender_losses (
    id BIGSERIAL PRIMARY KEY,
    write_off_id BIGINT NOT NULL REFERENCES p2p_loan_write_offs(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    principal_loss_paise BIGINT NOT NULL CHECK (principal_loss_paise >= 0),
    interest_loss_paise BIGINT NOT NULL CHECK (interest_loss_paise >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_write_off_lender UNIQUE (write_off_id, lender_id)
);
CREATE INDEX IF NOT EXISTS idx_write_off_losses_lender ON p2p_write_off_lender_losses (lender_id, agreement_id);

-- A written-off loan's repayment schedule is marked WRITTEN_OFF (its instalments are left as they
-- are, so a later recovery can still be recorded against them).
ALTER TABLE p2p_repayment_schedules DROP CONSTRAINT IF EXISTS p2p_repayment_schedules_status_check;
ALTER TABLE p2p_repayment_schedules ADD CONSTRAINT p2p_repayment_schedules_status_check CHECK (
    status IN ('ACTIVE', 'COMPLETED', 'SETTLED', 'CANCELLED', 'IN_DEFAULT', 'WRITTEN_OFF')
);
