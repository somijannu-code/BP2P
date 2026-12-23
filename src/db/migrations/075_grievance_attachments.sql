-- =============================================================================
-- Migration 075: Encrypted complaint / grievance file attachments (additive only)
-- Stores AES-256-GCM encrypted evidence files attached by customers or grievance
-- officers on a grievance_tickets row, separate from identity KYC documents.
-- =============================================================================

CREATE TABLE IF NOT EXISTS grievance_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES grievance_tickets(id) ON DELETE RESTRICT,
    uploaded_by_auth_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    uploaded_by_role VARCHAR(64) NOT NULL,
    uploaded_by_kind VARCHAR(16) NOT NULL CHECK (uploaded_by_kind IN ('CUSTOMER', 'STAFF')),
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    plaintext_bytes INTEGER NOT NULL CHECK (plaintext_bytes > 0),
    plaintext_sha256 CHAR(64) NOT NULL,
    ciphertext BYTEA NOT NULL,
    iv BYTEA NOT NULL,
    auth_tag BYTEA NOT NULL,
    key_label VARCHAR(64) NOT NULL,
    malware_scan_status VARCHAR(24) NOT NULL DEFAULT 'SKIPPED'
        CHECK (malware_scan_status IN ('CLEAN', 'INFECTED', 'PENDING', 'SKIPPED', 'QUARANTINED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_grievance_attachments_ticket_id
    ON grievance_attachments (ticket_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_grievance_attachments_uploaded_by
    ON grievance_attachments (uploaded_by_auth_user_id);
