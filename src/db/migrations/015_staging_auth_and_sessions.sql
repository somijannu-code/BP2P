-- =============================================================================
-- Migration 015: Staging Authentication, Session Lifecycle, MFA & Revocation
-- Phase 13: Production-Grade Staging Infrastructure & Deployment Readiness
-- Forward-only migration; preserves Migrations 001-014 immutable checksums.
-- =============================================================================

CREATE TABLE IF NOT EXISTS auth_users (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt VARCHAR(64) NOT NULL,
    role VARCHAR(32) NOT NULL CHECK (role IN (
        'BORROWER',
        'LENDER',
        'OPERATIONS',
        'OPERATIONS_MAKER',
        'OPERATIONS_CHECKER',
        'COLLECTIONS',
        'ADMIN',
        'COMPLIANCE',
        'GRO'
    )),
    participant_id BIGINT REFERENCES participants(id) ON DELETE RESTRICT,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LOCKED', 'SUSPENDED', 'DISABLED')),
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_totp_secret TEXT,
    oidc_issuer VARCHAR(255),
    oidc_subject VARCHAR(255),
    failed_login_attempts INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (oidc_issuer, oidc_subject)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    session_id VARCHAR(64) PRIMARY KEY,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    principal_user_id VARCHAR(64) NOT NULL,
    role VARCHAR(32) NOT NULL,
    csrf_token_hash VARCHAR(64) NOT NULL,
    mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    revocation_reason VARCHAR(128),
    rotated_from_session_id VARCHAR(64),
    ip_address VARCHAR(64),
    user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_revoked ON auth_sessions(revoked_at);

CREATE TABLE IF NOT EXISTS auth_recovery_tokens (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auth_audit_events (
    id BIGSERIAL PRIMARY KEY,
    event_type VARCHAR(64) NOT NULL,
    auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    session_id VARCHAR(64),
    actor_role VARCHAR(32),
    ip_address VARCHAR(64),
    outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED')),
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_auth_audit_events_user ON auth_audit_events(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_auth_audit_events_type ON auth_audit_events(event_type);
