-- =============================================================================
-- Migration 064: listing funding-deadline extensions and recoveries after a write-off (Phase 75)
-- Additive only.
--  * Staff may extend a published, not fully funded listing's funding deadline once, by at most the
--    draft policy maximum (14 days), maker-checker with each reviewer's own note. A rejected proposal
--    may be followed by a new one; at most one extension can ever be approved per listing.
--  * A borrower payment received after a loan was written off is paid to the lenders through the
--    usual repayment path and recorded here against the write-off, per lender, so each lender's
--    recorded loss and the published losses borne by lenders are reduced by what was recovered.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_listing_deadline_extensions (
    id BIGSERIAL PRIMARY KEY,
    listing_id BIGINT NOT NULL REFERENCES marketplace_listings(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING_CHECKER'
        CHECK (status IN ('PENDING_CHECKER', 'APPROVED', 'REJECTED')),
    previous_expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    extra_days SMALLINT NOT NULL CHECK (extra_days BETWEEN 1 AND 14),
    new_expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    policy_version VARCHAR(64) NOT NULL,
    maker_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    maker_notes TEXT NOT NULL CHECK (length(btrim(maker_notes)) >= 10),
    proposed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    checker_notes TEXT,
    decided_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_lde_new_after_previous CHECK (new_expires_at > previous_expires_at),
    CONSTRAINT chk_lde_maker_not_checker CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id),
    CONSTRAINT chk_lde_decided_fields CHECK (
        status = 'PENDING_CHECKER'
        OR (checker_user_id IS NOT NULL AND decided_at IS NOT NULL AND checker_notes IS NOT NULL AND length(btrim(checker_notes)) >= 10)
    )
);
-- One open proposal or one approved extension per listing.
CREATE UNIQUE INDEX IF NOT EXISTS uq_lde_one_open_or_approved
    ON p2p_listing_deadline_extensions (listing_id) WHERE status IN ('PENDING_CHECKER', 'APPROVED');

CREATE TABLE IF NOT EXISTS p2p_write_off_recoveries (
    id BIGSERIAL PRIMARY KEY,
    write_off_id BIGINT NOT NULL REFERENCES p2p_loan_write_offs(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    collection_id BIGINT NOT NULL REFERENCES p2p_borrower_collections(id) ON DELETE RESTRICT,
    attribution_id BIGINT NOT NULL REFERENCES p2p_lender_repayment_attributions(id) ON DELETE RESTRICT,
    principal_paise BIGINT NOT NULL CHECK (principal_paise >= 0),
    interest_paise BIGINT NOT NULL CHECK (interest_paise >= 0),
    received_on DATE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_write_off_recovery_attribution UNIQUE (attribution_id)
);
CREATE INDEX IF NOT EXISTS idx_write_off_recoveries_lender ON p2p_write_off_recoveries (lender_id, agreement_id);
CREATE INDEX IF NOT EXISTS idx_write_off_recoveries_write_off ON p2p_write_off_recoveries (write_off_id);
