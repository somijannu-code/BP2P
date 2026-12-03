-- =============================================================================
-- Migration 038: Phase 24 — DPDP Data Subject Rights & Retention Governance
-- Forward-only migration; preserves Migrations 001-037 immutable checksums.
-- Adds:
--   1. dpdp_data_subject_requests (DSAR export, data correction, erasure queue)
--   2. Maker-Checker review & legal-hold evaluation snapshot traceability
-- =============================================================================

CREATE TABLE IF NOT EXISTS dpdp_data_subject_requests (
    id BIGSERIAL PRIMARY KEY,
    request_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    requested_by_auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    actor_role VARCHAR(32) NOT NULL,
    request_type VARCHAR(32) NOT NULL CHECK (
        request_type IN (
            'DSAR_EXPORT',
            'DATA_CORRECTION',
            'ERASURE_REQUEST'
        )
    ),
    status VARCHAR(40) NOT NULL DEFAULT 'SUBMITTED' CHECK (
        status IN (
            'SUBMITTED',
            'UNDER_REVIEW',
            'MAKER_RECOMMENDED',
            'APPROVED_FOR_ANONYMIZATION',
            'DENIED_ACTIVE_CONTRACT',
            'DENIED_STATUTORY_RETENTION',
            'DENIED_LEGAL_HOLD',
            'REJECTED',
            'COMPLETED'
        )
    ),
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 3),
    requested_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
    evaluation_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    export_sha256 VARCHAR(64),
    maker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    maker_recommendation VARCHAR(40) CHECK (
        maker_recommendation IS NULL OR maker_recommendation IN (
            'APPROVE_ERASURE',
            'APPROVE_CORRECTION',
            'DENY_STATUTORY_RETENTION',
            'DENY_ACTIVE_CONTRACT',
            'DENY_LEGAL_HOLD',
            'REJECT'
        )
    ),
    maker_notes TEXT,
    maker_reviewed_at TIMESTAMP WITH TIME ZONE,
    checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    checker_decision VARCHAR(40) CHECK (
        checker_decision IS NULL OR checker_decision IN (
            'APPROVE',
            'DENY_STATUTORY_RETENTION',
            'DENY_ACTIVE_CONTRACT',
            'DENY_LEGAL_HOLD',
            'REJECT'
        )
    ),
    checker_notes TEXT,
    checker_decided_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dpdp_requests_participant
    ON dpdp_data_subject_requests(participant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dpdp_requests_status
    ON dpdp_data_subject_requests(status, created_at DESC);
