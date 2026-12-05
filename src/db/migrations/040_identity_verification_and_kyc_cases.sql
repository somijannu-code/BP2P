-- =============================================================================
-- Migration 040: Identity Verification from PAN + Aadhaar e-Document (Phase 58, ADR-001)
-- * identity_records becomes the single verified identity record per participant
--   (written only by IdentityVerificationService from verified provider data).
-- * Aadhaar columns become nullable: Aadhaar is voluntary under RBI KYC; customers
--   who decline are verified via an alternative route (officer-reviewed case).
-- * identity_verification_decisions: append-only audit of every automated decision.
-- * compliance_cases: at most one open case per participant and case type; reasons.
-- Additive / constraint-relaxing only. No data rewrite.
-- =============================================================================

ALTER TABLE identity_records ALTER COLUMN aadhaar_masked DROP NOT NULL;
ALTER TABLE identity_records ALTER COLUMN aadhaar_xml_hash DROP NOT NULL;
ALTER TABLE identity_records ALTER COLUMN uidai_ref_token DROP NOT NULL;

ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS gender VARCHAR(10)
    CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER'));
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS address_summary VARCHAR(255);
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS identity_source VARCHAR(30)
    CHECK (identity_source IS NULL OR identity_source IN ('AADHAAR_DIGILOCKER', 'CKYC', 'PAN_ONLY'));
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS verification_mode VARCHAR(10)
    CHECK (verification_mode IS NULL OR verification_mode IN ('SANDBOX', 'PRODUCTION'));
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS verification_status VARCHAR(20)
    CHECK (verification_status IS NULL OR verification_status IN ('AUTO_VERIFIED', 'EXCEPTION'));
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS name_match_score SMALLINT;
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS face_match_score SMALLINT;
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS pan_provider_reference VARCHAR(80);
ALTER TABLE identity_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS uq_identity_records_participant ON identity_records(participant_id);

CREATE TABLE IF NOT EXISTS identity_verification_decisions (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    decision VARCHAR(20) NOT NULL CHECK (decision IN ('AUTO_VERIFIED', 'EXCEPTION')),
    identity_source VARCHAR(30),
    verification_mode VARCHAR(10) NOT NULL CHECK (verification_mode IN ('SANDBOX', 'PRODUCTION')),
    pan_masked VARCHAR(10),
    aadhaar_masked VARCHAR(14),
    checks JSONB NOT NULL,
    exception_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    compliance_case_id UUID REFERENCES compliance_cases(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_identity_decisions_participant ON identity_verification_decisions(participant_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_identity_decisions_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE, DELETE and TRUNCATE are strictly prohibited on identity_verification_decisions.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_identity_decisions_immutability ON identity_verification_decisions;
CREATE TRIGGER trg_identity_decisions_immutability
BEFORE UPDATE OR DELETE ON identity_verification_decisions
FOR EACH ROW EXECUTE FUNCTION prevent_identity_decisions_mutation();

DROP TRIGGER IF EXISTS trg_identity_decisions_truncate ON identity_verification_decisions;
CREATE TRIGGER trg_identity_decisions_truncate
BEFORE TRUNCATE ON identity_verification_decisions
FOR EACH STATEMENT EXECUTE FUNCTION prevent_identity_decisions_mutation();

ALTER TABLE compliance_cases ADD COLUMN IF NOT EXISTS case_details JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_compliance_cases_one_open_per_type
    ON compliance_cases(participant_id, case_type)
    WHERE status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED');
