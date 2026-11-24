-- =============================================================================
-- Migration 033: P2P Repayment Payment Sequence Chronology & Maturity Hardening
-- Phase 26.1.2: Model A Servicing Integrity & Bulletproof Sequence Invariants
--
-- Objectives:
--   1. Add immutable, transactionally assigned payment_sequence_number INT to
--      p2p_simulated_payment_events scoped per installment.
--   2. Deterministically backfill existing rows using windowed ROW_NUMBER
--      over (PARTITION BY installment_id ORDER BY created_at ASC, id ASC).
--   3. Enforce CHECK (payment_sequence_number > 0) domain constraint.
--   4. Enforce UNIQUE (installment_id, payment_sequence_number) constraint to guarantee
--      deterministic LIFO reversal sequence regardless of primary key ID order or timestamps.
--   5. Drop redundant secondary index (avoiding write amplification over the UNIQUE backing index).
-- =============================================================================

-- 1. Exclusively lock table to prevent concurrent insertions during backfill
LOCK TABLE p2p_simulated_payment_events IN SHARE ROW EXCLUSIVE MODE;

-- 2. Add payment_sequence_number column if not already present
ALTER TABLE p2p_simulated_payment_events 
ADD COLUMN IF NOT EXISTS payment_sequence_number INT;

-- 2b. Drop unique constraint if already present to prevent transient collisions during re-sequencing
ALTER TABLE p2p_simulated_payment_events
DROP CONSTRAINT IF EXISTS uq_p2p_installment_payment_seq;

-- 3. Deterministically backfill existing rows (re-sequencing cleanly without partial-run collisions)
WITH numbered_events AS (
  SELECT 
    id, 
    ROW_NUMBER() OVER (
      PARTITION BY installment_id 
      ORDER BY created_at ASC, id ASC
    ) AS calculated_seq
  FROM p2p_simulated_payment_events
)
UPDATE p2p_simulated_payment_events e
SET payment_sequence_number = n.calculated_seq
FROM numbered_events n
WHERE e.id = n.id
  AND (e.payment_sequence_number IS NULL OR e.payment_sequence_number <> n.calculated_seq);

-- 4. Enforce NOT NULL and positive integer domain constraint
ALTER TABLE p2p_simulated_payment_events
ALTER COLUMN payment_sequence_number SET NOT NULL;

ALTER TABLE p2p_simulated_payment_events
DROP CONSTRAINT IF EXISTS chk_p2p_payment_sequence_positive;

ALTER TABLE p2p_simulated_payment_events
ADD CONSTRAINT chk_p2p_payment_sequence_positive CHECK (payment_sequence_number > 0);

-- 5. Enforce uniqueness constraint (implicitly creates unique B-tree index)
ALTER TABLE p2p_simulated_payment_events
DROP CONSTRAINT IF EXISTS uq_p2p_installment_payment_seq;

ALTER TABLE p2p_simulated_payment_events
ADD CONSTRAINT uq_p2p_installment_payment_seq UNIQUE (installment_id, payment_sequence_number);

-- 6. Clean up duplicate redundant index if it was previously created
DROP INDEX IF EXISTS idx_p2p_payment_events_installment_seq;

-- 7. Comments clarifying operational DPD vs statutory NPA asset classification
COMMENT ON TABLE p2p_simulated_payment_events IS 
'Simulated payment events recorded against P2P repayment installments. payment_sequence_number provides strict transaction-assigned monotonic sequence per installment for LIFO reversal.';

COMMENT ON COLUMN p2p_simulated_payment_events.payment_sequence_number IS 
'Strict monotonically increasing sequence number (1, 2, ...) scoped per installment, assigned under row lock to enforce LIFO reversals.';

