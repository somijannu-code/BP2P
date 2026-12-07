-- =============================================================================
-- Migration 048: Escrow reconciliation (Phase 65H)
-- Bank statement imports per escrow account and day; reconciliation runs that match every expected
-- movement (lender pay-ins in, escrow transfers out) to statement lines by direction + bank reference;
-- exceptions resolved by maker-checker. A transfer whose bank status is UNKNOWN can only be settled
-- (SUCCESS / FAILED) through an approved resolution backed by statement evidence.
-- =============================================================================

CREATE TABLE IF NOT EXISTS escrow_statement_imports (
    id BIGSERIAL PRIMARY KEY,
    import_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    escrow_account_id BIGINT NOT NULL REFERENCES escrow_provider_accounts(id) ON DELETE RESTRICT,
    statement_date DATE NOT NULL,
    source VARCHAR(24) NOT NULL CHECK (source IN ('BANK_FILE', 'SANDBOX_SIMULATOR')),
    lines_received INT NOT NULL CHECK (lines_received >= 0),
    lines_inserted INT NOT NULL CHECK (lines_inserted >= 0),
    lines_duplicate INT NOT NULL CHECK (lines_duplicate >= 0),
    content_sha256 VARCHAR(64) NOT NULL,
    imported_by_user_id BIGINT NOT NULL,
    imported_by_role VARCHAR(40) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE escrow_statement_lines ADD COLUMN IF NOT EXISTS import_id BIGINT REFERENCES escrow_statement_imports(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_escrow_statement_lines_acct_date ON escrow_statement_lines (escrow_account_id, value_date);

CREATE TABLE IF NOT EXISTS escrow_recon_runs (
    id BIGSERIAL PRIMARY KEY,
    run_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    escrow_account_id BIGINT NOT NULL REFERENCES escrow_provider_accounts(id) ON DELETE RESTRICT,
    business_date DATE NOT NULL,
    run_number INT NOT NULL CHECK (run_number >= 1),
    status VARCHAR(16) NOT NULL CHECK (status IN ('MATCHED', 'EXCEPTIONS')),
    expected_credits_paise BIGINT NOT NULL, expected_debits_paise BIGINT NOT NULL,
    bank_credits_paise BIGINT NOT NULL, bank_debits_paise BIGINT NOT NULL,
    matched_count INT NOT NULL, exception_count INT NOT NULL,
    statement_lines INT NOT NULL,
    run_by_user_id BIGINT NOT NULL, run_by_role VARCHAR(40) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_escrow_recon_run UNIQUE (escrow_account_id, business_date, run_number)
);

CREATE TABLE IF NOT EXISTS escrow_recon_items (
    id BIGSERIAL PRIMARY KEY,
    run_id BIGINT NOT NULL REFERENCES escrow_recon_runs(id) ON DELETE RESTRICT,
    kind VARCHAR(32) NOT NULL CHECK (kind IN ('MATCHED', 'MISSING_IN_BANK', 'MISSING_IN_APP', 'AMOUNT_MISMATCH', 'UNKNOWN_STATUS_IN_BANK')),
    direction VARCHAR(6) NOT NULL CHECK (direction IN ('CREDIT', 'DEBIT')),
    bank_reference VARCHAR(64),
    app_ref_type VARCHAR(16) CHECK (app_ref_type IN ('TRANSFER', 'PAYIN')),
    app_ref_id VARCHAR(64),
    statement_line_id BIGINT REFERENCES escrow_statement_lines(id) ON DELETE RESTRICT,
    expected_paise BIGINT,
    actual_paise BIGINT,
    resolution_status VARCHAR(16) NOT NULL CHECK (resolution_status IN ('NOT_REQUIRED', 'OPEN', 'PROPOSED', 'RESOLVED')),
    proposed_action VARCHAR(32) CHECK (proposed_action IN ('MARK_TRANSFER_SUCCESS', 'MARK_TRANSFER_FAILED', 'ACCEPT_WITH_EXPLANATION')),
    proposed_by_user_id BIGINT, proposed_notes VARCHAR(1000), proposed_at TIMESTAMP WITH TIME ZONE,
    resolved_by_user_id BIGINT, resolved_notes VARCHAR(1000), resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_recon_item_matched CHECK ((kind = 'MATCHED') = (resolution_status = 'NOT_REQUIRED')),
    CONSTRAINT chk_recon_item_proposed CHECK (resolution_status NOT IN ('PROPOSED', 'RESOLVED')
        OR (proposed_action IS NOT NULL AND proposed_by_user_id IS NOT NULL AND LENGTH(TRIM(proposed_notes)) >= 10)),
    CONSTRAINT chk_recon_item_resolved CHECK (resolution_status <> 'RESOLVED'
        OR (resolved_by_user_id IS NOT NULL AND resolved_by_user_id <> proposed_by_user_id AND LENGTH(TRIM(resolved_notes)) >= 5))
);
CREATE INDEX IF NOT EXISTS idx_escrow_recon_items_run ON escrow_recon_items (run_id, kind);
CREATE INDEX IF NOT EXISTS idx_escrow_recon_items_open ON escrow_recon_items (resolution_status) WHERE resolution_status IN ('OPEN', 'PROPOSED');

-- Resolved items are final.
CREATE OR REPLACE FUNCTION prevent_resolved_recon_item_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.resolution_status IN ('RESOLVED', 'NOT_REQUIRED') THEN
    RAISE EXCEPTION 'RECON_ITEM_FINAL: reconciliation item % is % and cannot change', OLD.id, OLD.resolution_status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_escrow_recon_items_final ON escrow_recon_items;
CREATE TRIGGER trg_escrow_recon_items_final BEFORE UPDATE OR DELETE ON escrow_recon_items
    FOR EACH ROW EXECUTE FUNCTION prevent_resolved_recon_item_mutation();

ALTER TABLE escrow_transfer_requests ADD COLUMN IF NOT EXISTS status_resolved_by_recon_item_id BIGINT REFERENCES escrow_recon_items(id) ON DELETE RESTRICT;
