-- =============================================================================
-- Migration 054: Deepvue Device Intelligence verdicts (Phase 67)
-- One row per device check at a sensitive moment (onboarding submit, later sign-in).
-- Stores only the verdict and Deepvue's opaque IDs — no personal data.
-- The browser reports the verdict, so it is a risk signal for staff review, not proof.
-- =============================================================================

CREATE TABLE IF NOT EXISTS device_risk_signals (
    id BIGSERIAL PRIMARY KEY,
    auth_user_id BIGINT NOT NULL,
    participant_id BIGINT,
    flow VARCHAR(32) NOT NULL CHECK (flow IN ('BORROWER_ONBOARDING', 'LENDER_ONBOARDING', 'LOGIN', 'SIGNUP')),
    action VARCHAR(16) NOT NULL CHECK (action IN ('ALLOW', 'REVIEW', 'BLOCK', 'UNAVAILABLE')),
    visitor_id VARCHAR(128),
    request_id VARCHAR(128),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_device_risk_signals_user ON device_risk_signals (auth_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_device_risk_signals_action ON device_risk_signals (action, created_at DESC) WHERE action IN ('REVIEW', 'BLOCK');
