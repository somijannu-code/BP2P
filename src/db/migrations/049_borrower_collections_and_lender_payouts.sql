-- =============================================================================
-- Migration 049: Borrower repayment collection into the Borrowers' Escrow and payout to lenders
-- (Phase 65J). RBI NBFC-P2P (amended Aug 2024): the borrower repays from their bank account into the
-- Borrowers' Escrow Account, from where funds go only to the respective lenders' bank accounts, and
-- may not stay in escrow beyond T+1.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_borrower_collections (
    id BIGSERIAL PRIMARY KEY,
    collection_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT NOT NULL REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    escrow_account_id BIGINT NOT NULL REFERENCES escrow_provider_accounts(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(16) NOT NULL CHECK (status IN ('RECEIVED', 'DISTRIBUTING', 'DISTRIBUTED')),
    source_account_masked VARCHAR(30) NOT NULL CHECK (source_account_masked ~ '^[X*][X* -]*[0-9]{0,4}$'),
    source_ifsc VARCHAR(11) NOT NULL,
    receipt_utr VARCHAR(64) NOT NULL UNIQUE,
    received_on DATE NOT NULL,
    must_clear_by DATE NOT NULL,
    payment_event_id BIGINT NOT NULL UNIQUE REFERENCES p2p_simulated_payment_events(id) ON DELETE RESTRICT,
    payer_auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    mode VARCHAR(12) NOT NULL CHECK (mode IN ('SANDBOX', 'PRODUCTION')),
    simulation_marker VARCHAR(120),
    distributed_on DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_collection_t1 CHECK (must_clear_by = received_on + 1),
    CONSTRAINT chk_collection_sandbox_marker CHECK (mode = 'PRODUCTION' OR simulation_marker IS NOT NULL),
    CONSTRAINT chk_collection_distributed CHECK (status <> 'DISTRIBUTED' OR distributed_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_p2p_borrower_collections_status ON p2p_borrower_collections (status, must_clear_by);
CREATE INDEX IF NOT EXISTS idx_p2p_borrower_collections_borrower ON p2p_borrower_collections (borrower_id, id DESC);

CREATE TABLE IF NOT EXISTS p2p_collection_payouts (
    id BIGSERIAL PRIMARY KEY,
    collection_id BIGINT NOT NULL REFERENCES p2p_borrower_collections(id) ON DELETE RESTRICT,
    attribution_id BIGINT NOT NULL UNIQUE REFERENCES p2p_lender_repayment_attributions(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(12) NOT NULL CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'UNKNOWN')),
    beneficiary_account_masked VARCHAR(30) CHECK (beneficiary_account_masked IS NULL OR beneficiary_account_masked ~ '^[X*][X* -]*[0-9]{0,4}$'),
    escrow_request_uuid VARCHAR(36),
    utr_number VARCHAR(64),
    paid_on DATE,
    last_error VARCHAR(300),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_collection_payout_paid CHECK (status <> 'PAID' OR (paid_on IS NOT NULL AND escrow_request_uuid IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_p2p_collection_payouts_collection ON p2p_collection_payouts (collection_id, status);

CREATE OR REPLACE FUNCTION prevent_paid_collection_payout_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'PAID' THEN
    RAISE EXCEPTION 'COLLECTION_PAYOUT_IMMUTABLE: payout % is PAID and cannot change', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_p2p_collection_payouts_paid_final ON p2p_collection_payouts;
CREATE TRIGGER trg_p2p_collection_payouts_paid_final BEFORE UPDATE OR DELETE ON p2p_collection_payouts
    FOR EACH ROW EXECUTE FUNCTION prevent_paid_collection_payout_mutation();

-- Reconciliation items may reference borrower collections.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'escrow_recon_items'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%PAYIN%'
  LOOP
    EXECUTE format('ALTER TABLE escrow_recon_items DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE escrow_recon_items ADD CONSTRAINT escrow_recon_items_app_ref_type_check CHECK (app_ref_type IN ('TRANSFER', 'PAYIN', 'COLLECTION'));

-- Escrow transfers gain the lender repayment payout type (inline CHECK replaced by a named one).
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'escrow_transfer_requests'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%DISBURSEMENT_TO_BORROWER%'
  LOOP
    EXECUTE format('ALTER TABLE escrow_transfer_requests DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE escrow_transfer_requests ADD CONSTRAINT chk_escrow_transfer_type CHECK (
    transfer_type IN ('DISBURSEMENT_TO_BORROWER', 'LENDER_CAPITAL_REFUND', 'INTER_ESCROW_SETTLEMENT', 'FEE_SWEEP', 'LENDER_REPAYMENT_PAYOUT')
);
