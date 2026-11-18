-- =============================================================================
-- Migration 017: External Provider Telemetry, OIDC PKCE Verifier & Delivery Callbacks
-- Phase 13.2: External Staging Deployment & Real Provider Connectivity
-- Forward-only migration; preserves Migrations 001-016 checksums untouched.
-- =============================================================================

-- 1. OIDC Auth Transactions: encrypted PKCE code_verifier & return path
ALTER TABLE oidc_auth_transactions
    ADD COLUMN IF NOT EXISTS code_verifier_encrypted TEXT;

ALTER TABLE oidc_auth_transactions
    ADD COLUMN IF NOT EXISTS post_login_redirect TEXT;

-- 2. Notification Delivery Logs: idempotency deduplication & external callback telemetry
ALTER TABLE notification_delivery_logs
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

ALTER TABLE notification_delivery_logs
    ADD COLUMN IF NOT EXISTS callback_status VARCHAR(32);

ALTER TABLE notification_delivery_logs
    ADD COLUMN IF NOT EXISTS callback_received_at TIMESTAMP WITH TIME ZONE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_delivery_idempotency
    ON notification_delivery_logs(idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notif_delivery_provider_msg
    ON notification_delivery_logs(provider_message_id)
    WHERE provider_message_id IS NOT NULL;

-- 3. Persistent External & Infrastructure Provider Health Telemetry (Section 11)
CREATE TABLE IF NOT EXISTS provider_health_telemetry (
    provider_key VARCHAR(64) PRIMARY KEY,
    provider_name VARCHAR(128) NOT NULL,
    environment VARCHAR(32) NOT NULL DEFAULT 'staging',
    connection_status VARCHAR(32) NOT NULL CHECK (connection_status IN (
        'CONNECTED_AND_VERIFIED',
        'CONNECTED_NOT_VERIFIED',
        'NOT_CONFIGURED',
        'DEGRADED',
        'SIMULATED',
        'NOT_TESTED'
    )),
    last_verified_at TIMESTAMP WITH TIME ZONE,
    last_failure_at TIMESTAMP WITH TIME ZONE,
    last_error_summary TEXT,
    health_check_result JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
