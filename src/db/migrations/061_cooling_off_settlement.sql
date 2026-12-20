-- =============================================================================
-- Migration 061: settling a cooling-off exit (Phase 73)
-- Additive only. After staff record the borrower's exit payment, a maker proposes the settlement
-- and a different checker approves it. Approval, in one transaction: credits the exit payment to the
-- Borrowers' Escrow, pays each lender back their principal share plus their pro-rata share of the
-- proportionate cost (sandbox rail only), cancels the remaining EMIs, and closes the loan with a
-- no-dues certificate (closure_type COOLING_OFF_EXIT).
-- =============================================================================

-- Exit lifecycle gains two states and the settlement maker-checker trail.
ALTER TABLE p2p_cooling_off_exits DROP CONSTRAINT IF EXISTS p2p_cooling_off_exits_status_check;
ALTER TABLE p2p_cooling_off_exits ADD CONSTRAINT p2p_cooling_off_exits_status_check CHECK (
    status IN ('REQUESTED', 'RECOMMENDED', 'AWAITING_BORROWER_PAYMENT', 'PAYMENT_RECORDED', 'SETTLEMENT_PROPOSED', 'SETTLED', 'REJECTED')
);
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settlement_maker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settlement_maker_notes TEXT;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settlement_maker_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settlement_checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settlement_checker_notes TEXT;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS settled_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE p2p_cooling_off_exits ADD COLUMN IF NOT EXISTS noc_number VARCHAR(48);
ALTER TABLE p2p_cooling_off_exits DROP CONSTRAINT IF EXISTS chk_cooling_off_settlement_sod;
ALTER TABLE p2p_cooling_off_exits ADD CONSTRAINT chk_cooling_off_settlement_sod CHECK (
    settlement_checker_user_id IS NULL OR settlement_maker_user_id IS NULL OR settlement_checker_user_id <> settlement_maker_user_id
);
ALTER TABLE p2p_cooling_off_exits DROP CONSTRAINT IF EXISTS chk_cooling_off_settled;
ALTER TABLE p2p_cooling_off_exits ADD CONSTRAINT chk_cooling_off_settled CHECK (
    status <> 'SETTLED' OR (settlement_checker_user_id IS NOT NULL AND settled_at IS NOT NULL AND noc_number IS NOT NULL
                            AND length(btrim(COALESCE(settlement_checker_notes, ''))) >= 10)
);

-- What each lender is paid back. principal + cost = amount; the sum over lenders equals the exit's
-- total_payable_paise to the paisa (checked by the service inside the settlement transaction).
CREATE TABLE IF NOT EXISTS p2p_cooling_off_lender_payouts (
    id BIGSERIAL PRIMARY KEY,
    payout_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    exit_id BIGINT NOT NULL REFERENCES p2p_cooling_off_exits(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    principal_paise BIGINT NOT NULL CHECK (principal_paise > 0),
    cost_paise BIGINT NOT NULL CHECK (cost_paise >= 0),
    amount_paise BIGINT NOT NULL CHECK (amount_paise = principal_paise + cost_paise),
    status VARCHAR(12) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'PAID')),
    beneficiary_account_masked VARCHAR(30),
    escrow_request_uuid VARCHAR(36),
    utr_number VARCHAR(64),
    paid_on DATE,
    mode VARCHAR(12) NOT NULL DEFAULT 'SANDBOX' CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_cooling_off_payout_lender UNIQUE (exit_id, lender_id),
    CONSTRAINT chk_cooling_off_payout_paid CHECK (status <> 'PAID' OR (paid_on IS NOT NULL AND escrow_request_uuid IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_cooling_off_payouts_lender ON p2p_cooling_off_lender_payouts (lender_id, id DESC);

-- A loan closed by a cooling-off exit is recorded as its own closure type.
ALTER TABLE p2p_loan_closures DROP CONSTRAINT IF EXISTS p2p_loan_closures_closure_type_check;
ALTER TABLE p2p_loan_closures ADD CONSTRAINT p2p_loan_closures_closure_type_check CHECK (
    closure_type IN ('NORMAL_MATURITY', 'COOLING_OFF_EXIT')
);
