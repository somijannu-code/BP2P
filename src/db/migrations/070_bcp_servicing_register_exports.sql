-- Phase 87 (additive): business-continuity servicing register exports.
-- RBI NBFC-P2P Directions 2025, paras 9(4), 56 and 58: a Board-approved Business Continuity Plan covering
-- safekeeping of information and documents and servicing of loans for their full tenure if the platform
-- closes, with arrangements for a third party to keep administering the loan agreements.
-- One row per requested export. A maker asks with a purpose and a note; a different checker approves or
-- rejects. On approval the register is built, encrypted with a one-time key (AES-256-GCM) and stored here;
-- the key is shown to the checker once and never stored (only its fingerprint). The requester downloads the
-- file. The encrypted file is cleared when it expires. No personal data is held outside the encrypted file.
CREATE TABLE IF NOT EXISTS bcp_register_exports (
  id BIGSERIAL PRIMARY KEY,
  export_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  purpose VARCHAR(40) NOT NULL CHECK (purpose IN ('BCP_DRILL', 'REGULATOR_INSPECTION', 'SUCCESSOR_SERVICER_HANDOVER')),
  recipient VARCHAR(200) NOT NULL CHECK (length(btrim(recipient)) > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'READY', 'DOWNLOADED', 'REJECTED', 'EXPIRED')),
  maker_user_id BIGINT NOT NULL,
  maker_role VARCHAR(32) NOT NULL,
  maker_notes TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checker_user_id BIGINT NULL,
  checker_role VARCHAR(32) NULL,
  checker_notes TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  as_of_date DATE NULL,
  schema_version VARCHAR(48) NULL,
  live_loans_count INTEGER NULL,
  closed_loans_count INTEGER NULL,
  participants_count INTEGER NULL,
  installments_count INTEGER NULL,
  outstanding_principal_paise BIGINT NULL,
  outstanding_total_paise BIGINT NULL,
  money_in_transit_paise BIGINT NULL,
  reconciled BOOLEAN NULL,
  reconciliation_issues INTEGER NULL,
  plaintext_sha256 CHAR(64) NULL,
  ciphertext_sha256 CHAR(64) NULL,
  key_fingerprint CHAR(16) NULL,
  ciphertext_bytes INTEGER NULL,
  ciphertext BYTEA NULL,
  expires_at TIMESTAMPTZ NULL,
  first_downloaded_at TIMESTAMPTZ NULL,
  download_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_bcp_register_maker_checker_distinct CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id),
  CONSTRAINT chk_bcp_register_notes CHECK (length(btrim(maker_notes)) >= 10)
);
CREATE INDEX IF NOT EXISTS idx_bcp_register_exports_status ON bcp_register_exports (status, requested_at DESC);
-- At most one request awaiting approval per maker.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bcp_register_exports_one_pending_per_maker
  ON bcp_register_exports (maker_user_id) WHERE status = 'PENDING_APPROVAL';
