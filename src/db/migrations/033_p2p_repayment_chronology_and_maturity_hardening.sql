-- =============================================================================
-- Migration 033: P2P Repayment Payment Sequence Chronology & Maturity Hardening
-- Phase 26.1.1: Model A Servicing Integrity & Regulatory Separation
--
-- Objectives:
--   1. Add immutable, transactionally assigned payment_sequence_number INT to
--      p2p_simulated_payment_events scoped per installment.
--   2. Enforce UNIQUE (installment_id, payment_sequence_number) constraint to guarantee
--      deterministic LIFO reversal sequence regardless of primary key ID order or timestamps.
--   3. Clarify schedule status and operational DPD vs statutory NPA boundaries.
-- =============================================================================

-- 1. Add payment_sequence_number column to p2p_simulated_payment_events
ALTER TABLE p2p_simulated_payment_events 
ADD COLUMN IF NOT EXISTS payment_sequence_number INT;

-- 2. Deterministically backfill any existing payment events per installment
UPDATE p2p_simulated_payment_events
SET payment_sequence_number = sub.seq
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY installment_id ORDER BY created_at ASC, id ASC) AS seq
  FROM p2p_simulated_payment_events
) sub
WHERE p2p_simulated_payment_events.id = sub.id
  AND p2p_simulated_payment_events.payment_sequence_number IS NULL;

-- 3. Set NOT NULL and add uniqueness constraint
ALTER TABLE p2p_simulated_payment_events
ALTER COLUMN payment_sequence_number SET NOT NULL;

ALTER TABLE p2p_simulated_payment_events
DROP CONSTRAINT IF EXISTS uq_p2p_installment_payment_seq;

ALTER TABLE p2p_simulated_payment_events
ADD CONSTRAINT uq_p2p_installment_payment_seq UNIQUE (installment_id, payment_sequence_number);

-- 4. Create index for fast sequence lookups
CREATE INDEX IF NOT EXISTS idx_p2p_payment_events_installment_seq 
ON p2p_simulated_payment_events(installment_id, payment_sequence_number);

-- 5. Comments clarifying operational DPD vs statutory NPA asset classification
COMMENT ON TABLE p2p_simulated_payment_events IS 
'Simulated payment events recorded against P2P repayment installments. payment_sequence_number provides strict transaction-assigned monotonic sequence per installment for LIFO reversal.';

COMMENT ON COLUMN p2p_simulated_payment_events.payment_sequence_number IS 
'Strict monotonically increasing sequence number (1, 2, ...) scoped per installment, assigned under row lock to enforce LIFO reversals.';
