-- =============================================================================
-- Migration 055: Deepvue hosted identity workflow runs (Phase 68)
-- One row per hosted Customer Onboarding run (PAN → DigiLocker e-Aadhaar → selfie/liveness →
-- face match → bank penny drop). Results are always re-read from Deepvue with our credentials;
-- webhook bodies are never trusted. Short-lived image URLs are never stored.
-- =============================================================================

CREATE TABLE IF NOT EXISTS identity_workflow_runs (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL,
    provider VARCHAR(16) NOT NULL DEFAULT 'DEEPVUE',
    workflow_id VARCHAR(36) NOT NULL,
    run_id VARCHAR(36) NOT NULL UNIQUE,
    reference_id VARCHAR(100) NOT NULL,
    status VARCHAR(24) NOT NULL,
    decision VARCHAR(16),
    error_code VARCHAR(40),
    error_check VARCHAR(64),
    customer_link_present BOOLEAN NOT NULL DEFAULT FALSE,
    checks JSONB NOT NULL DEFAULT '[]'::jsonb,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    last_synced_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_identity_workflow_runs_participant ON identity_workflow_runs (participant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_identity_workflow_runs_open ON identity_workflow_runs (status) WHERE status NOT IN ('completed', 'failed', 'expired', 'cancelled');
