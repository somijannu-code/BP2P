-- =============================================================================
-- Migration 034: P2P Repayment Historical Chronology Guard & Reversal Safety
-- Phase 26.1.3.1: Model A Servicing Integrity & Reconstructed Chronology Invariant
--
-- Objectives:
--   1. Add chronology_classification column to p2p_simulated_payment_events.
--      Domain: AUTHORITATIVE_HISTORICAL_ORDER, DETERMINISTIC_RECONSTRUCTED_ORDER,
--              AMBIGUOUS_HISTORICAL_ORDER, MANUALLY_RECONCILED.
--   2. Add external_settlement_reference to p2p_simulated_payment_events.
--   3. Add settlement_proof_reference and manual_reconciliation_ref to p2p_simulated_payment_reversals.
--   4. Allow HISTORICAL_CHRONOLOGY_RECONCILIATION exception type in p2p_reconciliation_exceptions.
--   5. Mark pre-existing multi-payment installments as DETERMINISTIC_RECONSTRUCTED_ORDER
--      so that automatic LIFO reversal is blocked until documented manual reconciliation.
-- =============================================================================

-- 1. Exclusively lock tables during migration
LOCK TABLE p2p_simulated_payment_events IN SHARE ROW EXCLUSIVE MODE;

-- 2. Add chronology_classification column
ALTER TABLE p2p_simulated_payment_events 
ADD COLUMN IF NOT EXISTS chronology_classification VARCHAR(64) DEFAULT 'AUTHORITATIVE_HISTORICAL_ORDER' NOT NULL;

-- 3. Add check constraint on chronology_classification
ALTER TABLE p2p_simulated_payment_events
DROP CONSTRAINT IF EXISTS chk_p2p_chronology_classification;

ALTER TABLE p2p_simulated_payment_events
ADD CONSTRAINT chk_p2p_chronology_classification CHECK (
  chronology_classification IN (
    'AUTHORITATIVE_HISTORICAL_ORDER',
    'DETERMINISTIC_RECONSTRUCTED_ORDER',
    'AMBIGUOUS_HISTORICAL_ORDER',
    'MANUALLY_RECONCILED'
  )
);

-- 4. Add external_settlement_reference to payment events
ALTER TABLE p2p_simulated_payment_events
ADD COLUMN IF NOT EXISTS external_settlement_reference VARCHAR(128);

-- 5. Add settlement proof columns to reversals table
ALTER TABLE p2p_simulated_payment_reversals
ADD COLUMN IF NOT EXISTS settlement_proof_reference VARCHAR(128);

ALTER TABLE p2p_simulated_payment_reversals
ADD COLUMN IF NOT EXISTS manual_reconciliation_ref VARCHAR(128);

-- 6. Add HISTORICAL_CHRONOLOGY_RECONCILIATION to reconciliation exceptions check constraint
ALTER TABLE p2p_reconciliation_exceptions
DROP CONSTRAINT IF EXISTS p2p_reconciliation_exceptions_exception_type_check;

ALTER TABLE p2p_reconciliation_exceptions
DROP CONSTRAINT IF EXISTS chk_p2p_exception_type;

ALTER TABLE p2p_reconciliation_exceptions
ADD CONSTRAINT chk_p2p_exception_type CHECK (
  exception_type IN (
    'OVERPAYMENT_ATTEMPTED',
    'NEGATIVE_BALANCE',
    'ATTRIBUTION_MISMATCH',
    'PRINCIPAL_DISCREPANCY',
    'INTEREST_DISCREPANCY',
    'DPD_MISMATCH',
    'ORPHAN_PAYMENT',
    'ZERO_ALLOCATION_LENDER',
    'ATTRIBUTION_DRIFT',
    'BALANCE_MISMATCH',
    'SCHEDULE_STATUS_MISMATCH',
    'HISTORICAL_CHRONOLOGY_RECONCILIATION',
    'DUPLICATE_PAYMENT_DETECTED'
  )
);

-- 7. Deterministically classify pre-migration multi-payment installments as DETERMINISTIC_RECONSTRUCTED_ORDER
WITH multi_payment_installments AS (
  SELECT installment_id 
  FROM p2p_simulated_payment_events 
  GROUP BY installment_id 
  HAVING COUNT(*) > 1
)
UPDATE p2p_simulated_payment_events e
SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER'
FROM multi_payment_installments m
WHERE e.installment_id = m.installment_id
  AND e.chronology_classification = 'AUTHORITATIVE_HISTORICAL_ORDER';

-- 8. Table comments clarifying chronology safety
COMMENT ON COLUMN p2p_simulated_payment_events.chronology_classification IS
'Chronology authority classification: AUTHORITATIVE_HISTORICAL_ORDER (real-time row-lock monotonic sequence), DETERMINISTIC_RECONSTRUCTED_ORDER (backfilled via ROW_NUMBER; auto-reversal blocked), AMBIGUOUS_HISTORICAL_ORDER (conflicting sequences), MANUALLY_RECONCILED (supervisor verified).';
