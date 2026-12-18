-- =============================================================================
-- Migration 057: Aadhaar via DigiLocker and selfie liveness / face match (Phase 72)
-- ADR-001: identity details come from PAN and the Aadhaar e-document. These tables keep only
-- what the identity decision needs:
--   * identity_digilocker_sessions: one consent-based DigiLocker session per attempt. The browser
--     state is stored only as a SHA-256 hash; a session can be completed once, by the same
--     participant, before it expires. From the e-Aadhaar only the last 4 digits, name, date of
--     birth, gender and a district/state/pincode summary are kept — never the full Aadhaar
--     number. The Aadhaar photo is held encrypted (AES-256-GCM) only until the face match is
--     done or photo_purge_after passes, then removed (data minimisation, DPDP Act 2023).
--   * identity_selfie_checks: result of each liveness + face match check. The selfie image is
--     not stored; only its SHA-256 and the provider's results.
-- Additive only: no existing table changes.
-- =============================================================================

CREATE TABLE IF NOT EXISTS identity_digilocker_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    auth_user_id BIGINT NOT NULL,
    state_sha256 VARCHAR(64) NOT NULL UNIQUE,
    provider_transaction_id VARCHAR(128),
    status VARCHAR(16) NOT NULL DEFAULT 'INITIATED'
        CHECK (status IN ('INITIATED', 'CONSUMED', 'RETRIEVED', 'FAILED')),
    failure_code VARCHAR(64),
    aadhaar_last4 CHAR(4) CHECK (aadhaar_last4 IS NULL OR aadhaar_last4 ~ '^[0-9]{4}$'),
    full_name VARCHAR(200),
    date_of_birth DATE,
    gender VARCHAR(10) CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER')),
    address_summary VARCHAR(200),
    photo_encrypted TEXT,
    photo_sha256 VARCHAR(64),
    photo_purge_after TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    retrieved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_digilocker_retrieved CHECK (status <> 'RETRIEVED' OR (aadhaar_last4 IS NOT NULL AND retrieved_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_digilocker_sessions_participant ON identity_digilocker_sessions (participant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS identity_selfie_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    digilocker_session_id UUID REFERENCES identity_digilocker_sessions(id) ON DELETE RESTRICT,
    selfie_sha256 VARCHAR(64) NOT NULL,
    liveness_status VARCHAR(16) NOT NULL CHECK (liveness_status IN ('LIVE', 'NOT_LIVE', 'NO_FACE', 'UNAVAILABLE')),
    liveness_score NUMERIC(7,3),
    face_status VARCHAR(16) NOT NULL CHECK (face_status IN ('MATCH', 'NO_MATCH', 'NO_FACE', 'UNAVAILABLE', 'NOT_PERFORMED')),
    face_score NUMERIC(7,3),
    failure_code VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_selfie_checks_participant ON identity_selfie_checks (participant_id, created_at DESC);
