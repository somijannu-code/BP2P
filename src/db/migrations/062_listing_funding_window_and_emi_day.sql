-- =============================================================================
-- Migration 062: listing funding window and preferred EMI day (Phase 74)
-- Additive only.
--  * A published listing is open for funding until its funding deadline (expires_at, already set at
--    publish). The daily LISTING_EXPIRY job moves listings that pass the deadline without full funding
--    to EXPIRED and expires their open lender commitments. No lender money is collected before a
--    listing is fully funded (pay-ins are requested only after the agreement is signed), so expiry
--    has nothing to refund; the job refuses to expire a listing if any pay-in exists for it.
--  * The borrower may choose a preferred EMI day (1-10 of the month) when applying; the repayment
--    schedule falls on that day from the first month that is at least 15 days after payout.
-- Window length and EMI-day rule are DRAFT policy values pending Board approval.
-- =============================================================================

ALTER TABLE marketplace_listings ADD COLUMN IF NOT EXISTS funding_window_days SMALLINT;
ALTER TABLE marketplace_listings ADD COLUMN IF NOT EXISTS funding_policy_version VARCHAR(64);
ALTER TABLE marketplace_listings ADD COLUMN IF NOT EXISTS expired_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS chk_mkt_funding_window_days;
ALTER TABLE marketplace_listings ADD CONSTRAINT chk_mkt_funding_window_days CHECK (
    funding_window_days IS NULL OR (funding_window_days BETWEEN 1 AND 60)
);
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS chk_mkt_expired_has_time;
ALTER TABLE marketplace_listings ADD CONSTRAINT chk_mkt_expired_has_time CHECK (
    status <> 'EXPIRED' OR expired_at IS NOT NULL OR expires_at IS NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mkt_open_deadline ON marketplace_listings(expires_at)
    WHERE status IN ('ACTIVE', 'FUNDING_IN_PROGRESS');

ALTER TABLE borrower_loan_requests ADD COLUMN IF NOT EXISTS preferred_emi_day SMALLINT;
ALTER TABLE borrower_loan_requests DROP CONSTRAINT IF EXISTS chk_blr_preferred_emi_day;
ALTER TABLE borrower_loan_requests ADD CONSTRAINT chk_blr_preferred_emi_day CHECK (
    preferred_emi_day IS NULL OR (preferred_emi_day BETWEEN 1 AND 10)
);

ALTER TABLE p2p_repayment_schedules ADD COLUMN IF NOT EXISTS preferred_emi_day SMALLINT;
ALTER TABLE p2p_repayment_schedules DROP CONSTRAINT IF EXISTS chk_p2p_sched_preferred_emi_day;
ALTER TABLE p2p_repayment_schedules ADD CONSTRAINT chk_p2p_sched_preferred_emi_day CHECK (
    preferred_emi_day IS NULL OR (preferred_emi_day BETWEEN 1 AND 10)
);
