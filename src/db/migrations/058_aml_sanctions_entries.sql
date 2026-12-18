-- =============================================================================
-- Migration 058: UN Security Council sanctions list entries (Phase 72).
-- The refresh job downloads the official UN consolidated list (XML) and replaces the UNSC_* rows
-- here in one transaction; aml_screening_sources keeps the version, checksum and refresh time.
-- Screening matches a customer's normalised name against primary names and aliases.
-- The MHA UAPA Fourth Schedule is published as PDF only: it is loaded by compliance staff, not scraped.
-- Additive only: no existing table changes.
-- =============================================================================

CREATE TABLE IF NOT EXISTS aml_sanctions_entries (
    id BIGSERIAL PRIMARY KEY,
    source_code VARCHAR(50) NOT NULL,
    list_type VARCHAR(120),
    reference_number VARCHAR(64) NOT NULL,
    entity_type VARCHAR(16) NOT NULL CHECK (entity_type IN ('INDIVIDUAL', 'ENTITY')),
    primary_name VARCHAR(500) NOT NULL,
    aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
    normalized_names TEXT[] NOT NULL,
    list_version VARCHAR(50) NOT NULL,
    loaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_aml_sanctions_entry UNIQUE (source_code, reference_number)
);

CREATE INDEX IF NOT EXISTS idx_aml_sanctions_entries_names ON aml_sanctions_entries USING GIN (normalized_names);
