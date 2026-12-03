-- =============================================================================
-- Migration 039: Phase 25 — Durable Encrypted Servicing Evidence Storage
-- Forward-only migration; preserves Migrations 001-038 immutable checksums.
-- Replaces ephemeral in-memory servicing evidence vault with durable
-- PostgreSQL-backed AES-256-GCM encrypted byte storage + statutory retention
-- and Legal Hold enforcement.
-- =============================================================================

CREATE TABLE IF NOT EXISTS p2p_servicing_evidence_objects (
    id BIGSERIAL PRIMARY KEY,
    object_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    evidence_document_uri VARCHAR(512) NOT NULL UNIQUE,
    agreement_id BIGINT NOT NULL,
    installment_id BIGINT NOT NULL,
    uploaded_by_user_id BIGINT NOT NULL,
    participant_id BIGINT,
    file_name VARCHAR(255) NOT NULL CHECK (char_length(trim(file_name)) > 0),
    mime_type VARCHAR(64) NOT NULL CHECK (
        mime_type IN ('application/pdf', 'image/jpeg', 'image/png')
    ),
    file_size_bytes INT NOT NULL CHECK (
        file_size_bytes > 0 AND file_size_bytes <= 10485760
    ),
    raw_bytes_sha256 VARCHAR(64) NOT NULL CHECK (char_length(raw_bytes_sha256) = 64),
    encrypted_payload BYTEA NOT NULL CHECK (octet_length(encrypted_payload) > 0),
    encryption_iv BYTEA NOT NULL CHECK (octet_length(encryption_iv) = 12),
    encryption_auth_tag BYTEA NOT NULL CHECK (octet_length(encryption_auth_tag) = 16),
    encryption_algorithm VARCHAR(32) NOT NULL DEFAULT 'AES-256-GCM',
    encryption_key_version VARCHAR(64) NOT NULL DEFAULT 'v1-docvault-hmac',
    version INT NOT NULL DEFAULT 1 CHECK (version >= 1),
    storage_backend VARCHAR(64) NOT NULL DEFAULT 'POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING',
    is_tampered BOOLEAN NOT NULL DEFAULT FALSE,
    retention_category VARCHAR(64) NOT NULL DEFAULT 'TRANSACTION_RECORDS',
    retention_until TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '5 years'),
    is_legal_hold BOOLEAN NOT NULL DEFAULT FALSE,
    legal_hold_reason TEXT,
    legal_hold_placed_by BIGINT,
    legal_hold_placed_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE,
    deleted_by_user_id BIGINT,
    deletion_reason TEXT,
    uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_servicing_evidence_agreement
    ON p2p_servicing_evidence_objects(agreement_id, installment_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_servicing_evidence_participant
    ON p2p_servicing_evidence_objects(participant_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_servicing_evidence_legal_hold
    ON p2p_servicing_evidence_objects(is_legal_hold, retention_until);

CREATE OR REPLACE FUNCTION trg_prevent_protected_evidence_delete()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.is_legal_hold = TRUE THEN
        RAISE EXCEPTION 'LEGAL_HOLD_DELETION_PROHIBITED: Cannot delete evidence % while legal hold is active.', OLD.evidence_document_uri;
    END IF;
    IF OLD.retention_until > CURRENT_TIMESTAMP THEN
        RAISE EXCEPTION 'STATUTORY_RETENTION_DELETION_PROHIBITED: Cannot delete evidence % prior to retention deadline %.', OLD.evidence_document_uri, OLD.retention_until;
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prevent_protected_evidence_delete ON p2p_servicing_evidence_objects;
CREATE TRIGGER prevent_protected_evidence_delete
BEFORE DELETE ON p2p_servicing_evidence_objects
FOR EACH ROW
EXECUTE FUNCTION trg_prevent_protected_evidence_delete();

COMMENT ON TABLE p2p_servicing_evidence_objects IS
'Durable staging storage for AES-256-GCM encrypted servicing evidence bytes with SHA-256 verification, PMLA 5-year statutory retention deadline, and legal hold protection.';
