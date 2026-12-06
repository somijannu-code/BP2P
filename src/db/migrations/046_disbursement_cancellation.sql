-- =============================================================================
-- Migration 046: Disbursement cancellation / rejection (Phase 65E)
-- A REQUESTED disbursement may be withdrawn by its requester or rejected by a checker; an APPROVED
-- one may be cancelled by a checker (e.g. the lenders' funds were returned under T+1). Every
-- cancellation records who, when and why. Cancelled and failed disbursements become immutable,
-- like settled ones. Cancelling moves no money; lender pay-ins stay with their funding call.
-- =============================================================================

ALTER TABLE p2p_disbursements ADD COLUMN IF NOT EXISTS cancelled_by_user_id BIGINT;
ALTER TABLE p2p_disbursements ADD COLUMN IF NOT EXISTS cancelled_by_role VARCHAR(40);
ALTER TABLE p2p_disbursements ADD COLUMN IF NOT EXISTS cancellation_reason VARCHAR(1000);
ALTER TABLE p2p_disbursements ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE p2p_disbursements DROP CONSTRAINT IF EXISTS chk_disb_cancelled_fields;
ALTER TABLE p2p_disbursements ADD CONSTRAINT chk_disb_cancelled_fields CHECK (
    status <> 'CANCELLED' OR (cancelled_by_user_id IS NOT NULL AND cancelled_at IS NOT NULL
                              AND cancellation_reason IS NOT NULL AND LENGTH(TRIM(cancellation_reason)) >= 10)
);

CREATE OR REPLACE FUNCTION prevent_settled_disbursement_mutation() RETURNS trigger AS $$
BEGIN
  IF OLD.status IN ('SETTLED', 'CANCELLED', 'FAILED') THEN
    RAISE EXCEPTION '% disbursement % is immutable', LOWER(OLD.status), OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
