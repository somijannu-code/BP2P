-- =============================================================================
-- Migration 067: Deepvue identity workflow outcomes feed the KYC decision (Phase 80)
-- Additive only. A completed hosted-workflow run is turned into the same ADR-001
-- identity decision (identity_records + identity_verification_decisions + KYC_REVIEW case)
-- exactly once; staff can re-check a PAN that the workflow could not verify.
-- No personal values are added here: check results hold outcomes and scores only.
-- =============================================================================

ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_processing_started_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_processed_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_decision VARCHAR(20);
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_decision_id BIGINT;
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_reasons JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_check_results JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE identity_workflow_runs ADD COLUMN IF NOT EXISTS kyc_error VARCHAR(80);

ALTER TABLE identity_workflow_runs DROP CONSTRAINT IF EXISTS chk_identity_workflow_runs_kyc_decision;
ALTER TABLE identity_workflow_runs ADD CONSTRAINT chk_identity_workflow_runs_kyc_decision
    CHECK (kyc_decision IS NULL OR kyc_decision IN ('AUTO_VERIFIED', 'EXCEPTION'));
ALTER TABLE identity_workflow_runs DROP CONSTRAINT IF EXISTS fk_identity_workflow_runs_kyc_decision;
ALTER TABLE identity_workflow_runs ADD CONSTRAINT fk_identity_workflow_runs_kyc_decision
    FOREIGN KEY (kyc_decision_id) REFERENCES identity_verification_decisions(id) ON DELETE RESTRICT;
-- A processed run always names its decision.
ALTER TABLE identity_workflow_runs DROP CONSTRAINT IF EXISTS chk_identity_workflow_runs_kyc_processed;
ALTER TABLE identity_workflow_runs ADD CONSTRAINT chk_identity_workflow_runs_kyc_processed
    CHECK (kyc_processed_at IS NULL OR (kyc_decision IS NOT NULL AND kyc_decision_id IS NOT NULL));

-- Which workflow run (if any) produced an identity decision.
ALTER TABLE identity_verification_decisions ADD COLUMN IF NOT EXISTS workflow_run_id VARCHAR(36);
CREATE INDEX IF NOT EXISTS idx_identity_verification_decisions_workflow_run
    ON identity_verification_decisions (workflow_run_id) WHERE workflow_run_id IS NOT NULL;

-- Staff PAN re-checks (audit + rate limit). PAN is stored masked only.
CREATE TABLE IF NOT EXISTS identity_pan_rechecks (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    workflow_run_id VARCHAR(36),
    requested_by_user_id BIGINT NOT NULL,
    requested_by_role VARCHAR(30) NOT NULL,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) >= 10),
    pan_masked VARCHAR(10),
    pan_result VARCHAR(20) NOT NULL CHECK (pan_result IN ('FOUND', 'NOT_FOUND', 'UNAVAILABLE', 'ERROR')),
    decision VARCHAR(20) CHECK (decision IS NULL OR decision IN ('AUTO_VERIFIED', 'EXCEPTION')),
    decision_id BIGINT REFERENCES identity_verification_decisions(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_identity_pan_rechecks_participant ON identity_pan_rechecks (participant_id, created_at DESC);

-- System closure of a KYC case after a clean re-check is recorded as its own action.
ALTER TABLE compliance_case_actions DROP CONSTRAINT IF EXISTS compliance_case_actions_action_type_check;
ALTER TABLE compliance_case_actions ADD CONSTRAINT compliance_case_actions_action_type_check CHECK (
    action_type IN ('CASE_CREATED', 'ASSIGNED', 'DOCS_REQUESTED', 'MAKER_SUBMITTED', 'CHECKER_APPROVED', 'CHECKER_REJECTED',
                    'ESCALATED', 'CASE_CLOSED', 'EVIDENCE_UPDATED')
);
