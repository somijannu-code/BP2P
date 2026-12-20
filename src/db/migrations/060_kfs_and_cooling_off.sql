-- =============================================================================
-- Migration 060: Key Fact Statement acknowledgement and cooling-off exit requests (Phase 73)
-- Additive only. Sandbox: no money moves; staff record the borrower's sandbox repayment.
--  - p2p_kfs_acknowledgements: the borrower read the Key Fact Statement (version + hash of the exact
--    terms shown) before signing the agreement. One row per agreement version per borrower.
--  - p2p_cooling_off_exits: borrower's exit within the cooling-off period, by paying principal plus
--    proportionate APR for the days used, with no penalty. Maker-checker with the reviewer's own notes.
--    This is its own path: it is not a prepayment and is not subject to the prepayment policy gate.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_kfs_acknowledgements (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_version_number INT NOT NULL CHECK (agreement_version_number > 0),
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    kfs_version VARCHAR(40) NOT NULL,
    kfs_hash CHAR(64) NOT NULL CHECK (kfs_hash ~ '^[0-9a-f]{64}$'),
    acknowledged_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ip_address VARCHAR(64),
    user_agent VARCHAR(300),
    CONSTRAINT uq_kfs_ack UNIQUE (agreement_id, agreement_version_number, borrower_id)
);

CREATE TABLE IF NOT EXISTS p2p_cooling_off_exits (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    requested_by_auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    disbursed_on DATE NOT NULL,
    requested_on DATE NOT NULL,
    days_used INT NOT NULL CHECK (days_used >= 0),
    cooling_off_days INT NOT NULL CHECK (cooling_off_days > 0),
    principal_paise BIGINT NOT NULL CHECK (principal_paise > 0),
    apr_bps INT NOT NULL CHECK (apr_bps >= 0),
    proportionate_cost_paise BIGINT NOT NULL CHECK (proportionate_cost_paise >= 0),
    total_payable_paise BIGINT NOT NULL CHECK (total_payable_paise = principal_paise + proportionate_cost_paise),
    borrower_reason TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK (
        status IN ('REQUESTED', 'RECOMMENDED', 'AWAITING_BORROWER_PAYMENT', 'PAYMENT_RECORDED', 'REJECTED')
    ),
    maker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    maker_notes TEXT,
    maker_at TIMESTAMP WITH TIME ZONE,
    checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    checker_notes TEXT,
    checker_at TIMESTAMP WITH TIME ZONE,
    payment_recorded_by BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    payment_reference VARCHAR(64),
    payment_notes TEXT,
    payment_recorded_at TIMESTAMP WITH TIME ZONE,
    mode VARCHAR(12) NOT NULL DEFAULT 'SANDBOX' CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_cooling_off_window CHECK (days_used <= cooling_off_days),
    CONSTRAINT chk_cooling_off_checker_differs CHECK (checker_user_id IS NULL OR maker_user_id IS NULL OR checker_user_id <> maker_user_id)
);
-- At most one open or completed exit per loan; a rejected request can be followed by a new one.
CREATE UNIQUE INDEX IF NOT EXISTS uq_cooling_off_exit_active ON p2p_cooling_off_exits (agreement_id) WHERE status <> 'REJECTED';
CREATE INDEX IF NOT EXISTS idx_cooling_off_exits_status ON p2p_cooling_off_exits (status, id DESC);
