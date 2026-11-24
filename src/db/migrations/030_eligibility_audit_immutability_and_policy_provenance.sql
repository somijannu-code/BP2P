-- =============================================================================
-- Migration 030: Eligibility Audit Log Immutability & Board Policy Provenance
-- Phase 24.1: Genuine Append-Only Audit Retention & Truth in Policy Governance
--
-- Regulatory Baseline:
--   - RBI Master Direction – NBFC-P2P Directions, 2025:
--       Paragraph 23(1): Mandatory Participant Due Diligence
--       Paragraph 4(11): Customer Due Diligence (KYC Direction 2016)
--       Paragraph 32(1): Board-Approved Participant Eligibility Criteria
--       Paragraph 47: Information Technology Framework & Audit Trail Integrity
--   - Digital Personal Data Protection (DPDP) Act, 2023:
--       Section 17(1): Exemption from Erasure for Compliance with Statutory Laws
--   - Prevention of Money Laundering Act (PMLA), 2002:
--       Section 12: Mandatory Maintenance and Retention of CDD Records (5 Years)
--
-- Core Invariants Enforced:
--   1. Strict Append-Only Audit Immutability: Eliminates trigger-depth bypass (pg_trigger_depth() > 1).
--      UPDATE, DELETE, and TRUNCATE operations are unconditionally prohibited.
--   2. Safe Referential Integrity: Replaces ON DELETE CASCADE on audit and decision tables with ON DELETE RESTRICT.
--      Historical audit events and decision records cannot be purged by deleting parent entities.
--   3. Board Policy Provenance: Explicit separation of Board-approved policies vs. provisional sandbox test fixtures.
--      Provisional policies cannot claim board approval or authorize live regulated operations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Replace Inappropriate Cascading Foreign Keys with ON DELETE RESTRICT
-- -----------------------------------------------------------------------------

-- Drop cascade foreign keys on participant_eligibility_audit_events
ALTER TABLE participant_eligibility_audit_events
    DROP CONSTRAINT IF EXISTS participant_eligibility_audit_events_decision_id_fkey,
    DROP CONSTRAINT IF EXISTS participant_eligibility_audit_events_participant_id_fkey;

ALTER TABLE participant_eligibility_audit_events
    ADD CONSTRAINT participant_eligibility_audit_events_decision_id_fkey
        FOREIGN KEY (decision_id) REFERENCES participant_eligibility_decisions(id) ON DELETE RESTRICT,
    ADD CONSTRAINT participant_eligibility_audit_events_participant_id_fkey
        FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE RESTRICT;

-- Drop cascade foreign key on participant_eligibility_decisions
ALTER TABLE participant_eligibility_decisions
    DROP CONSTRAINT IF EXISTS participant_eligibility_decisions_participant_id_fkey;

ALTER TABLE participant_eligibility_decisions
    ADD CONSTRAINT participant_eligibility_decisions_participant_id_fkey
        FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE RESTRICT;

-- -----------------------------------------------------------------------------
-- 2. Genuine Append-Only Immutability: Eliminate Trigger-Depth Bypass
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_eligibility_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    -- Strict append-only invariant: unconditionally reject UPDATE and DELETE
    -- No bypass under any nesting depth, cascading operation, or application role
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited on participant_eligibility_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_eligibility_audit_events_immutability ON participant_eligibility_audit_events;

CREATE TRIGGER trg_eligibility_audit_events_immutability
BEFORE UPDATE OR DELETE ON participant_eligibility_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_eligibility_audit_events_mutation();

-- -----------------------------------------------------------------------------
-- 3. Prevent TRUNCATE on Audit Events Table
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_eligibility_audit_events_truncate()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: TRUNCATE operation is strictly prohibited on participant_eligibility_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_eligibility_audit_events_truncate ON participant_eligibility_audit_events;

CREATE TRIGGER trg_eligibility_audit_events_truncate
BEFORE TRUNCATE ON participant_eligibility_audit_events
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_eligibility_audit_events_truncate();

-- -----------------------------------------------------------------------------
-- 4. Board-Approved Policy Provenance Schema Enhancements
-- -----------------------------------------------------------------------------

ALTER TABLE participant_eligibility_policies
    ADD COLUMN IF NOT EXISTS approval_status VARCHAR(32) NOT NULL DEFAULT 'PROVISIONAL',
    ADD COLUMN IF NOT EXISTS is_board_approved BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_production_authorized BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS provisional_notice TEXT,
    ADD COLUMN IF NOT EXISTS approval_evidence_uri TEXT;

-- Drop NOT NULL from board approval metadata until formal board convening
ALTER TABLE participant_eligibility_policies
    ALTER COLUMN board_approval_reference DROP NOT NULL,
    ALTER COLUMN board_approval_date DROP NOT NULL;

-- Enforce valid approval statuses and prevent provisional policies from claiming board approval
ALTER TABLE participant_eligibility_policies
    DROP CONSTRAINT IF EXISTS chk_policy_approval_status,
    DROP CONSTRAINT IF EXISTS chk_policy_board_approval;

ALTER TABLE participant_eligibility_policies
    ADD CONSTRAINT chk_policy_approval_status CHECK (
        approval_status IN ('DRAFT', 'PROVISIONAL', 'BOARD_APPROVED', 'REJECTED', 'SUPERSEDED')
    ),
    ADD CONSTRAINT chk_policy_board_approval CHECK (
        (is_board_approved = FALSE AND is_production_authorized = FALSE AND approval_status IN ('DRAFT', 'PROVISIONAL', 'REJECTED')) OR
        (is_board_approved = TRUE AND approval_status IN ('BOARD_APPROVED', 'SUPERSEDED') AND board_approval_date IS NOT NULL AND approval_evidence_uri IS NOT NULL AND LENGTH(TRIM(approval_evidence_uri)) >= 10)
    );

-- -----------------------------------------------------------------------------
-- 5. Reclassify Seeded Policy as Sandbox Provisional
-- -----------------------------------------------------------------------------

UPDATE participant_eligibility_policies
SET policy_name = 'Bankscart Provisional Participant Eligibility Policy 2025 (Sandbox v1.0)',
    approval_status = 'PROVISIONAL',
    is_board_approved = FALSE,
    is_production_authorized = FALSE,
    board_approval_reference = 'PROVISIONAL_PENDING_BOARD_CONVENING',
    board_approval_date = NULL,
    approval_evidence_uri = NULL,
    provisional_notice = 'SANDBOX TESTING ONLY: Policy thresholds (age 21, income ₹15,000, FOIR 65%, bureau 620) are internal provisional parameters pending formal Board of Directors review and signed resolution pursuant to RBI NBFC-P2P Directions 2025 Paragraph 32(1). Not authorized for live regulated lending.'
WHERE policy_version = 'BANKSCART_POLICY_2025_V1';
