-- =============================================================================
-- Migration 043: External provider call log (Phase 65)
-- One row per outbound provider call (KYC, e-sign, payments, bureau...). Operational
-- and audit evidence WITHOUT personal data: no request/response bodies, no URLs with
-- query strings, no identifiers such as PAN, Aadhaar or account numbers.
-- =============================================================================

CREATE TABLE IF NOT EXISTS provider_call_log (
    id BIGSERIAL PRIMARY KEY,
    provider VARCHAR(32) NOT NULL,
    operation VARCHAR(64) NOT NULL,
    outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('SUCCESS', 'CLIENT_ERROR', 'SERVER_ERROR', 'TIMEOUT', 'NETWORK_ERROR', 'CIRCUIT_OPEN', 'BLOCKED')),
    http_status INTEGER,
    provider_sub_code VARCHAR(64),
    provider_transaction_id VARCHAR(128),
    attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 0),
    latency_ms INTEGER,
    participant_id BIGINT,
    mode VARCHAR(16) NOT NULL CHECK (mode IN ('SANDBOX', 'PILOT', 'PRODUCTION', 'TEST')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_provider_call_log_provider_time ON provider_call_log (provider, operation, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_provider_call_log_participant ON provider_call_log (participant_id, created_at DESC) WHERE participant_id IS NOT NULL;
