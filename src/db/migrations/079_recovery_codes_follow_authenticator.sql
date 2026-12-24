-- =============================================================================
-- Migration 079: recovery codes stop working when the authenticator changes (additive)
-- Recovery codes (migration 074) belong to one authenticator. Whenever a person's authenticator is replaced, reset by
-- two colleagues or turned off, by whichever route, the codes written down for the old one are removed.
-- =============================================================================

CREATE OR REPLACE FUNCTION mfa_recovery_codes_follow_authenticator() RETURNS trigger AS $$
BEGIN
  DELETE FROM mfa_recovery_codes WHERE auth_user_id = NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_mfa_recovery_codes_follow_authenticator ON auth_users;
CREATE TRIGGER trg_mfa_recovery_codes_follow_authenticator AFTER UPDATE OF mfa_totp_secret ON auth_users
  FOR EACH ROW WHEN (OLD.mfa_totp_secret IS DISTINCT FROM NEW.mfa_totp_secret)
  EXECUTE FUNCTION mfa_recovery_codes_follow_authenticator();
