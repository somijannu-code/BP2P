-- =============================================================================
-- Migration 044: P2P loan disbursement (Phase 65C)
-- Lifecycle: agreement PRE_DISBURSEMENT_READY → disbursement REQUESTED (maker) → APPROVED
-- (independent checker) → SETTLED (escrow transfer) → agreement DISBURSED → repayment schedule
-- anchored to the value date. In sandbox the escrow transfer is simulated; live execution is
-- locked by FinancialExecutionGate (production + RBI CoR + NOF + LIVE_DISBURSEMENT_ENABLED).
-- =============================================================================

-- 1. Agreement status gains DISBURSED (inline CHECK replaced by a named one).
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'p2p_loan_agreements'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%PRE_DISBURSEMENT_READY%'
  LOOP
    EXECUTE format('ALTER TABLE p2p_loan_agreements DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE p2p_loan_agreements ADD CONSTRAINT chk_p2p_loan_agreements_status CHECK (
  status IN (
    'AGREEMENT_DRAFT', 'AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE', 'ALL_PARTIES_ACCEPTED',
    'PRE_DISBURSEMENT_READY', 'DISBURSED', 'CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED'
  )
);

-- 2. Disbursements.
CREATE TABLE IF NOT EXISTS p2p_disbursements (
    id BIGSERIAL PRIMARY KEY,
    disbursement_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    principal_paise BIGINT NOT NULL CHECK (principal_paise > 0),
    fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (fee_paise >= 0),
    net_amount_paise BIGINT NOT NULL CHECK (net_amount_paise > 0),
    status VARCHAR(16) NOT NULL CHECK (status IN ('REQUESTED', 'APPROVED', 'SETTLED', 'FAILED', 'CANCELLED')),
    beneficiary_account_masked VARCHAR(30) NOT NULL,
    beneficiary_ifsc VARCHAR(11) NOT NULL,
    maker_user_id BIGINT NOT NULL,
    maker_notes TEXT,
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checker_user_id BIGINT,
    checker_notes TEXT,
    approved_at TIMESTAMP WITH TIME ZONE,
    escrow_request_uuid VARCHAR(64),
    provider_reference VARCHAR(128),
    utr_number VARCHAR(64),
    value_date DATE,
    settled_at TIMESTAMP WITH TIME ZONE,
    failure_reason VARCHAR(200),
    mode VARCHAR(16) NOT NULL CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    simulation_marker VARCHAR(80),
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_disb_net CHECK (net_amount_paise = principal_paise - fee_paise),
    CONSTRAINT chk_disb_maker_checker CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id),
    CONSTRAINT chk_disb_settled_fields CHECK (status <> 'SETTLED' OR (value_date IS NOT NULL AND settled_at IS NOT NULL AND checker_user_id IS NOT NULL)),
    CONSTRAINT chk_disb_sandbox_marker CHECK (mode <> 'SANDBOX' OR simulation_marker IS NOT NULL)
);

-- At most one live (non-terminal-failure) disbursement per agreement.
CREATE UNIQUE INDEX IF NOT EXISTS uq_p2p_disbursements_one_active
  ON p2p_disbursements (agreement_id) WHERE status IN ('REQUESTED', 'APPROVED', 'SETTLED');

-- 3. Per-lender debits from the lenders' escrow (Model A: each lender's own commitment).
CREATE TABLE IF NOT EXISTS p2p_disbursement_lender_debits (
    id BIGSERIAL PRIMARY KEY,
    disbursement_id BIGINT NOT NULL REFERENCES p2p_disbursements(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    commitment_id BIGINT NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    funding_status VARCHAR(24) NOT NULL CHECK (funding_status IN ('PENDING', 'SIMULATED_FUNDED', 'FUNDED', 'DEBITED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_disb_debit_commitment UNIQUE (disbursement_id, commitment_id)
);

-- 4. Append-only event trail.
CREATE TABLE IF NOT EXISTS p2p_disbursement_events (
    id BIGSERIAL PRIMARY KEY,
    disbursement_id BIGINT NOT NULL REFERENCES p2p_disbursements(id) ON DELETE RESTRICT,
    event_type VARCHAR(32) NOT NULL,
    from_status VARCHAR(16),
    to_status VARCHAR(16),
    actor_user_id BIGINT,
    actor_role VARCHAR(32),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION prevent_p2p_disbursement_event_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'p2p_disbursement_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_disbursement_events_immutable ON p2p_disbursement_events;
CREATE TRIGGER trg_p2p_disbursement_events_immutable
  BEFORE UPDATE OR DELETE ON p2p_disbursement_events
  FOR EACH ROW EXECUTE FUNCTION prevent_p2p_disbursement_event_mutation();

-- A settled disbursement is final.
CREATE OR REPLACE FUNCTION prevent_settled_disbursement_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'SETTLED' THEN
    RAISE EXCEPTION 'settled disbursement % is immutable', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_disbursements_settled_immutable ON p2p_disbursements;
CREATE TRIGGER trg_p2p_disbursements_settled_immutable
  BEFORE UPDATE OR DELETE ON p2p_disbursements
  FOR EACH ROW EXECUTE FUNCTION prevent_settled_disbursement_mutation();

CREATE INDEX IF NOT EXISTS idx_p2p_disbursements_status ON p2p_disbursements (status, created_at DESC);
