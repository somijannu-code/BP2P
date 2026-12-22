-- =============================================================================
-- Migration 066: KYC document storage, malware scan states, access log (Phase 79)
-- Additive. Before this, KYC uploads were encrypted and then discarded: only the
-- metadata row in kyc_documents was kept. From now on the encrypted bytes are kept in
-- kyc_document_blobs (database backend; the code keeps a storage interface so an object
-- store can replace this table later). Every read of a stored file is logged.
-- =============================================================================

-- 1. Scan outcome detail and whether the file bytes are stored.
ALTER TABLE kyc_documents ADD COLUMN IF NOT EXISTS has_stored_file BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE kyc_documents ADD COLUMN IF NOT EXISTS malware_scan_engine VARCHAR(50);
ALTER TABLE kyc_documents ADD COLUMN IF NOT EXISTS malware_scan_detail VARCHAR(200);
ALTER TABLE kyc_documents ADD COLUMN IF NOT EXISTS malware_scanned_at TIMESTAMP WITH TIME ZONE;

-- A scan that errored or timed out is QUARANTINED: never CLEAN, never downloadable.
ALTER TABLE kyc_documents DROP CONSTRAINT IF EXISTS kyc_documents_malware_scan_status_check;
ALTER TABLE kyc_documents ADD CONSTRAINT kyc_documents_malware_scan_status_check
  CHECK (malware_scan_status IN ('CLEAN', 'INFECTED', 'PENDING', 'SKIPPED', 'QUARANTINED'));
-- The original default (migration 007) was CLEAN: a row written without a scan result must never claim it.
ALTER TABLE kyc_documents ALTER COLUMN malware_scan_status SET DEFAULT 'PENDING';

-- 2. Encrypted file bytes (AES-256-GCM envelope from the document vault).
CREATE TABLE IF NOT EXISTS kyc_document_blobs (
    document_id UUID PRIMARY KEY REFERENCES kyc_documents(id) ON DELETE RESTRICT,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    storage_backend VARCHAR(20) NOT NULL DEFAULT 'DATABASE' CHECK (storage_backend IN ('DATABASE')),
    ciphertext BYTEA,
    iv BYTEA NOT NULL CHECK (octet_length(iv) = 12),
    auth_tag BYTEA NOT NULL CHECK (octet_length(auth_tag) = 16),
    algorithm VARCHAR(20) NOT NULL DEFAULT 'AES-256-GCM' CHECK (algorithm = 'AES-256-GCM'),
    key_label VARCHAR(80) NOT NULL,
    plaintext_sha256 VARCHAR(64) NOT NULL,
    plaintext_bytes INT NOT NULL CHECK (plaintext_bytes > 0 AND plaintext_bytes <= 10485760),
    retain_until DATE NOT NULL,
    purged_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Bytes are present until purged, and gone once purged.
    CONSTRAINT kyc_document_blobs_purge_state CHECK ((purged_at IS NULL) = (ciphertext IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_kyc_document_blobs_participant ON kyc_document_blobs(participant_id);
CREATE INDEX IF NOT EXISTS idx_kyc_document_blobs_retain ON kyc_document_blobs(retain_until) WHERE purged_at IS NULL;

-- 3. Every attempt to read a stored file, granted or refused.
CREATE TABLE IF NOT EXISTS kyc_document_access_log (
    id BIGSERIAL PRIMARY KEY,
    document_id UUID NOT NULL,
    participant_id BIGINT,
    accessed_by_user_id BIGINT,
    accessor_role VARCHAR(40),
    action VARCHAR(20) NOT NULL CHECK (action IN ('LINK_ISSUED', 'DOWNLOAD')),
    outcome VARCHAR(10) NOT NULL CHECK (outcome IN ('GRANTED', 'DENIED')),
    reason VARCHAR(200),
    accessed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_kyc_document_access_log_document ON kyc_document_access_log(document_id, accessed_at DESC);
