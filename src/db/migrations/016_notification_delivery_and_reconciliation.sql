-- =============================================================================
-- Migration 016: External Notification Delivery Audit & OIDC PKCE Transactions
-- Phase 13.1: Real Deployment, Live Infrastructure & Production Integration
-- Forward-only migration; preserves Migrations 001-015 checksums untouched.
-- =============================================================================

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
    id BIGSERIAL PRIMARY KEY,
    delivery_uuid VARCHAR(64) NOT NULL UNIQUE,
    participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL,
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('EMAIL', 'SMS', 'OTP_SMS', 'OTP_EMAIL')),
    provider_name VARCHAR(64) NOT NULL,
    recipient_masked VARCHAR(255) NOT NULL,
    template_code VARCHAR(64) NOT NULL,
    delivery_status VARCHAR(32) NOT NULL CHECK (
        delivery_status IN ('QUEUED', 'DELIVERED', 'FAILED', 'RETRYING', 'NOT_CONFIGURED')
    ),
    attempt_count INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    provider_message_id VARCHAR(128),
    failure_reason TEXT,
    correlation_id VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notif_delivery_participant ON notification_delivery_logs(participant_id);
CREATE INDEX IF NOT EXISTS idx_notif_delivery_status ON notification_delivery_logs(delivery_status);

CREATE TABLE IF NOT EXISTS oidc_auth_transactions (
    state VARCHAR(64) PRIMARY KEY,
    nonce VARCHAR(64) NOT NULL,
    code_verifier_hash VARCHAR(64) NOT NULL,
    redirect_uri TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_oidc_tx_expires ON oidc_auth_transactions(expires_at);
