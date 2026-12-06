-- =============================================================================
-- Migration 045: Lender pay-in to the Lenders' Escrow Account (Phase 65D)
-- RBI Master Direction NBFC-P2P (amended 16 Aug 2024):
--   * lender funds move only lender's bank account -> Lenders' Escrow Account -> the specific
--     borrower's bank account;
--   * funds may not stay in an escrow account beyond T+1 (T = date of receipt); anything not
--     disbursed by then is returned to the lender's own bank account.
-- Model: per-loan FUNDING CALL (opened by operations once the agreement is ready). Each lender
-- pays exactly their own commitment by an explicit action (Model A — nothing is auto-invested or
-- auto-allocated). Disbursement consumes those exact pay-ins. Unused pay-ins are refunded by T+1.
-- Also: escrow_transfer_requests.beneficiary_account may hold only a MASKED account number.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_funding_calls (
    id BIGSERIAL PRIMARY KEY,
    funding_call_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'FUNDED', 'CONSUMED', 'EXPIRED', 'CANCELLED')),
    total_amount_paise BIGINT NOT NULL CHECK (total_amount_paise > 0),
    pay_by_date DATE NOT NULL,
    opened_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    opened_by_role VARCHAR(40) NOT NULL,
    consumed_by_disbursement_id BIGINT REFERENCES p2p_disbursements(id) ON DELETE RESTRICT,
    closed_reason VARCHAR(200),
    mode VARCHAR(12) NOT NULL CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    simulation_marker VARCHAR(120),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_funding_call_consumed CHECK (status <> 'CONSUMED' OR consumed_by_disbursement_id IS NOT NULL),
    CONSTRAINT chk_funding_call_sandbox_marker CHECK (mode = 'PRODUCTION' OR simulation_marker IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_p2p_funding_calls_one_live
    ON p2p_funding_calls (agreement_id) WHERE status IN ('OPEN', 'FUNDED', 'CONSUMED');

CREATE TABLE IF NOT EXISTS p2p_lender_payins (
    id BIGSERIAL PRIMARY KEY,
    payin_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    funding_call_id BIGINT NOT NULL REFERENCES p2p_funding_calls(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    commitment_id BIGINT NOT NULL REFERENCES lender_commitments(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(16) NOT NULL DEFAULT 'AWAITING_FUNDS'
        CHECK (status IN ('AWAITING_FUNDS', 'RECEIVED', 'ALLOCATED', 'REFUNDED', 'EXPIRED')),
    source_account_masked VARCHAR(30),
    source_ifsc VARCHAR(11),
    payer_auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    receipt_utr VARCHAR(64),
    received_on DATE,
    must_clear_by DATE,
    allocated_disbursement_id BIGINT REFERENCES p2p_disbursements(id) ON DELETE RESTRICT,
    refund_escrow_request_uuid VARCHAR(36),
    refund_utr VARCHAR(64),
    refunded_on DATE,
    idempotency_key VARCHAR(128) UNIQUE,
    simulation_marker VARCHAR(120),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_p2p_lender_payins_call_commitment UNIQUE (funding_call_id, commitment_id),
    -- Money received: who paid, from which (own, verified, masked) account, and the T+1 deadline.
    CONSTRAINT chk_payin_received_fields CHECK (
        status IN ('AWAITING_FUNDS', 'EXPIRED') OR (
            received_on IS NOT NULL AND must_clear_by = received_on + 1
            AND source_account_masked IS NOT NULL AND source_ifsc IS NOT NULL AND receipt_utr IS NOT NULL)
    ),
    CONSTRAINT chk_payin_source_masked CHECK (source_account_masked IS NULL OR source_account_masked ~ '^[X*][X* -]*[0-9]{0,4}$'),
    CONSTRAINT chk_payin_allocated CHECK (status <> 'ALLOCATED' OR allocated_disbursement_id IS NOT NULL),
    CONSTRAINT chk_payin_refunded CHECK (status <> 'REFUNDED' OR (refunded_on IS NOT NULL AND refund_escrow_request_uuid IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_p2p_lender_payins_lender ON p2p_lender_payins (lender_id, status);
CREATE INDEX IF NOT EXISTS idx_p2p_lender_payins_clear_by ON p2p_lender_payins (status, must_clear_by);

-- Terminal pay-ins (ALLOCATED / REFUNDED / EXPIRED) are immutable.
CREATE OR REPLACE FUNCTION prevent_terminal_payin_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('ALLOCATED', 'REFUNDED', 'EXPIRED') THEN
    RAISE EXCEPTION 'PAYIN_IMMUTABLE: pay-in % is % and cannot be changed', OLD.id, OLD.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_prevent_terminal_payin_mutation ON p2p_lender_payins;
CREATE TRIGGER trg_prevent_terminal_payin_mutation BEFORE UPDATE OR DELETE ON p2p_lender_payins
    FOR EACH ROW EXECUTE FUNCTION prevent_terminal_payin_mutation();

CREATE TABLE IF NOT EXISTS p2p_lender_payin_events (
    id BIGSERIAL PRIMARY KEY,
    funding_call_id BIGINT NOT NULL REFERENCES p2p_funding_calls(id) ON DELETE RESTRICT,
    payin_id BIGINT REFERENCES p2p_lender_payins(id) ON DELETE RESTRICT,
    event_type VARCHAR(40) NOT NULL,
    from_status VARCHAR(16),
    to_status VARCHAR(16),
    actor_user_id BIGINT,
    actor_role VARCHAR(40),
    notes VARCHAR(1000),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_p2p_lender_payin_events_call ON p2p_lender_payin_events (funding_call_id, id);

CREATE OR REPLACE FUNCTION prevent_payin_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'PAYIN_EVENTS_APPEND_ONLY: pay-in events cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_prevent_payin_event_mutation ON p2p_lender_payin_events;
CREATE TRIGGER trg_prevent_payin_event_mutation BEFORE UPDATE OR DELETE ON p2p_lender_payin_events
    FOR EACH ROW EXECUTE FUNCTION prevent_payin_event_mutation();

-- Escrow transfer requests: never store a full bank account number (finding F65-2).
UPDATE escrow_transfer_requests
   SET beneficiary_account = 'XXXX-XXXX-' || RIGHT(REGEXP_REPLACE(beneficiary_account, '[^0-9]', '', 'g'), 4)
 WHERE beneficiary_account !~ '^[X*][X* -]*[0-9]{0,4}$';
ALTER TABLE escrow_transfer_requests DROP CONSTRAINT IF EXISTS chk_escrow_beneficiary_account_masked;
ALTER TABLE escrow_transfer_requests ADD CONSTRAINT chk_escrow_beneficiary_account_masked
    CHECK (beneficiary_account ~ '^[X*][X* -]*[0-9]{0,4}$');
