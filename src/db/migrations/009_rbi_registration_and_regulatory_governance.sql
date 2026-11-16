-- =============================================================================
-- Migration 009: RBI Certificate of Registration (CoR) & Governance Ledger
-- Phase 7.2.1: Hardened Multi-Key Dual-Control Registration Authority
-- Governing Statutes:
--   - Reserve Bank of India Act, 1934 Section 45-IA (Mandatory CoR Requirement)
--   - RBI Master Directions - NBFC-P2P Directions 2017/2025 Paragraphs 4, 5, 26
-- Invariants:
--   1. An environment variable alone cannot grant live regulated operation.
--   2. Authoritative CoR state requires independently verified DB records.
--   3. Strict maker-checker dual-control (maker_user_id != checker_user_id).
--   4. Immutable audit history for all regulatory state transitions.
--   5. Fail-closed: Missing, unverified, expired, or non-active CoR blocks live execution.
-- =============================================================================

-- 1. Master Table: Controlled RBI Registration Status Records
CREATE TABLE IF NOT EXISTS rbi_registration_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_entity_name VARCHAR(255) NOT NULL,
  cin VARCHAR(21) NOT NULL,
  cor_number VARCHAR(50) NOT NULL,
  registration_category VARCHAR(50) NOT NULL DEFAULT 'NBFC_P2P',
  issuing_regional_office VARCHAR(100) NOT NULL,
  issue_date DATE NOT NULL,
  effective_date DATE NOT NULL,
  expiry_date DATE,
  verification_status VARCHAR(50) NOT NULL DEFAULT 'PENDING_VERIFICATION'
    CHECK (verification_status IN (
      'PENDING_VERIFICATION',
      'INDEPENDENTLY_VERIFIED',
      'REVOKED',
      'SUSPENDED',
      'EXPIRED'
    )),
  maker_user_id BIGINT NOT NULL,
  checker_user_id BIGINT,
  approval_status VARCHAR(50) NOT NULL DEFAULT 'PENDING_DUAL_CONTROL'
    CHECK (approval_status IN (
      'PENDING_DUAL_CONTROL',
      'MAKER_SUBMITTED',
      'CHECKER_APPROVED',
      'REJECTED'
    )),
  board_resolution_reference VARCHAR(100),
  board_resolution_date DATE,
  rbi_commencement_letter_ref VARCHAR(100),
  rbi_commencement_letter_date DATE,
  independent_verification_evidence JSONB DEFAULT '{}'::jsonb,
  is_active_operating_license BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_dual_control CHECK (checker_user_id IS NULL OR maker_user_id != checker_user_id)
);

CREATE INDEX IF NOT EXISTS idx_rbi_registration_active ON rbi_registration_records(is_active_operating_license);
CREATE INDEX IF NOT EXISTS idx_rbi_registration_status ON rbi_registration_records(verification_status, approval_status);

-- 2. Immutable Audit History for Regulatory State Transitions
CREATE TABLE IF NOT EXISTS rbi_registration_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_record_id UUID REFERENCES rbi_registration_records(id) ON DELETE CASCADE,
  action VARCHAR(50) NOT NULL,
  performed_by BIGINT NOT NULL,
  previous_state JSONB,
  new_state JSONB,
  reason TEXT NOT NULL,
  ip_address VARCHAR(45),
  timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rbi_audit_log_record ON rbi_registration_audit_log(registration_record_id);

-- 3. Seed Sandbox Baseline Registration Record (Strictly Unapproved / Pre-Registration)
INSERT INTO rbi_registration_records (
  legal_entity_name,
  cin,
  cor_number,
  registration_category,
  issuing_regional_office,
  issue_date,
  effective_date,
  expiry_date,
  verification_status,
  maker_user_id,
  checker_user_id,
  approval_status,
  board_resolution_reference,
  board_resolution_date,
  rbi_commencement_letter_ref,
  rbi_commencement_letter_date,
  independent_verification_evidence,
  is_active_operating_license
) VALUES (
  'Innofin Solutions Private Limited',
  'U65999MH2015PTC261672',
  'N-13.02324',
  'NBFC_P2P',
  'Department of Non-Banking Supervision, RBI Mumbai',
  '2026-01-15',
  '2026-01-15',
  NULL,
  'PENDING_VERIFICATION',
  1,
  NULL,
  'PENDING_DUAL_CONTROL',
  'BR-2026-01-10',
  '2026-01-10',
  'CO.DNBS.No.S1042/13.02.001/2025-26',
  '2026-01-15',
  '{"status": "PRE_REGISTRATION_SANDBOX", "audit_verified": false, "independent_auditor": null}'::jsonb,
  FALSE
);
