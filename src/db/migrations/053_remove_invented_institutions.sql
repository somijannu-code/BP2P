-- =============================================================================
-- Migration 053: Remove invented institutions from seeded data (Phase 66 audit)
-- Earlier seeds named real institutions as if they were Bankscart's partners or registration:
--   * escrow accounts: "ICICI Trusteeship Services Limited" / "ICICI Bank Limited" / ICIC IFSC
--   * rbi_registration_records: a row for "Innofin Solutions Private Limited" with a CIN,
--     an RBI CoR number, board resolution and RBI letter references — none of which exist
--     for Bankscart (no RBI registration has been granted).
--   * consent purpose text naming "LenDenClub".
-- No trustee, escrow bank or RBI registration exists yet. With no registration record the
-- governance check fails closed ("NO_RBI_REGISTRATION_RECORD_FOUND"), which is the truth.
-- Data correction only; applied migrations 005/007/009 are not edited (checksums stay valid).
-- =============================================================================

UPDATE escrow_provider_accounts
SET trustee_name = 'Escrow trustee (to be appointed) — sandbox',
    bank_name = 'Escrow bank (to be appointed)',
    ifsc_code = 'SBXN0000011',
    updated_at = CURRENT_TIMESTAMP
WHERE trustee_name ILIKE '%ICICI%' OR bank_name ILIKE '%ICICI%' OR ifsc_code LIKE 'ICIC%';

ALTER TABLE escrow_provider_accounts ALTER COLUMN trustee_name SET DEFAULT 'Escrow trustee (to be appointed) — sandbox';
ALTER TABLE escrow_provider_accounts ALTER COLUMN bank_name SET DEFAULT 'Escrow bank (to be appointed)';

DELETE FROM rbi_registration_records
WHERE legal_entity_name = 'Innofin Solutions Private Limited'
  AND is_active_operating_license = FALSE
  AND verification_status = 'PENDING_VERIFICATION';

UPDATE consent_purposes
SET description = 'Terms governing use of the Bankscart P2P platform.'
WHERE purpose_code = 'TERMS_OF_SERVICE' AND description LIKE '%LenDenClub%';
