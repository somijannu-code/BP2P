-- Phase 89B (additive): customer contact and bank account changes.
--   1. participants: where the mobile number came from, and when the customer confirmed it with a code.
--      Only a confirmed number counts as a complete contact (continuity register).
--   2. Numbers typed in onboarding before migration 071 are carried over to the participant record.
--      Older sign-ups stored a made-up 98/99 number: those are marked UNKNOWN and unconfirmed, never deleted.
--   3. contact_change_requests: one pending mobile or email change per customer, confirmed with a code sent
--      to the new contact. Only a keyed hash of the code is stored; the new contact is cleared once finished.
--   4. bank_account_changes: a new payout/repayment account, checked by name and used only after a
--      waiting period of at least 24 hours. One waiting change per customer.

ALTER TABLE participants ADD COLUMN IF NOT EXISTS mobile_source VARCHAR(20) NULL;
ALTER TABLE participants ADD COLUMN IF NOT EXISTS mobile_confirmed_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_mobile_source_check') THEN
    -- SIGN_UP, ONBOARDING, PROFILE: typed by the customer there. CONTACT_CHANGE: confirmed with a code.
    -- UNKNOWN: no record that the customer ever gave this number.
    ALTER TABLE participants ADD CONSTRAINT participants_mobile_source_check
      CHECK (mobile_source IS NULL OR mobile_source IN ('SIGN_UP', 'ONBOARDING', 'PROFILE', 'CONTACT_CHANGE', 'UNKNOWN'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_mobile_confirmed_check') THEN
    ALTER TABLE participants ADD CONSTRAINT participants_mobile_confirmed_check
      CHECK (mobile_confirmed_at IS NULL OR mobile_number IS NOT NULL);
  END IF;
END $$;

-- 2a. Carry over numbers typed in onboarding. The stored number is replaced only when there is none, or when
--     it has the pattern the old sign-up invented (98/99 + 8 digits) and the customer has not changed it since.
--     A number that two customers typed, or that another record already holds, is left alone.
WITH typed AS (
  SELECT DISTINCT ON (pid) pid, uid, mobile FROM (
    SELECT COALESCE(u.participant_id, o.participant_id) AS pid, u.id AS uid, o.updated_at,
           RIGHT(regexp_replace(COALESCE(o.step_data->'basicProfile'->>'mobileNumber', o.step_data->>'mobileNumber', ''), '\D', '', 'g'), 10) AS mobile
      FROM onboarding_progress o JOIN auth_users u ON u.id = o.auth_user_id
  ) t
  WHERE pid IS NOT NULL AND mobile ~ '^[6-9][0-9]{9}$'
  ORDER BY pid, updated_at DESC
), carried AS (
  UPDATE participants p
     SET mobile_number = t.mobile, mobile_source = 'ONBOARDING', updated_at = CURRENT_TIMESTAMP
    FROM typed t
   WHERE p.id = t.pid AND p.mobile_source IS NULL AND p.mobile_number IS DISTINCT FROM t.mobile
     AND (p.mobile_number IS NULL OR p.mobile_number ~ '^9[89][0-9]{8}$')
     AND NOT EXISTS (SELECT 1 FROM auth_audit_events a WHERE a.auth_user_id = t.uid AND a.event_type = 'MOBILE_NUMBER_CHANGED')
     AND NOT EXISTS (SELECT 1 FROM participants q WHERE q.mobile_number = t.mobile AND q.id <> p.id)
     AND NOT EXISTS (SELECT 1 FROM typed t2 WHERE t2.mobile = t.mobile AND t2.pid <> t.pid)
  RETURNING t.uid, t.mobile
)
INSERT INTO auth_audit_events (event_type, auth_user_id, actor_role, outcome, details_json)
SELECT 'MOBILE_NUMBER_CARRIED_OVER', uid, 'SYSTEM', 'SUCCESS',
       jsonb_build_object('source', 'ONBOARDING', 'nextMasked', 'XXXXXX' || RIGHT(mobile, 4), 'confirmed', FALSE, 'migration', '072')
  FROM carried;

-- 2b. Label every other stored number. None of them has been confirmed by code.
UPDATE participants p SET mobile_source =
  CASE
    WHEN EXISTS (SELECT 1 FROM auth_users u JOIN auth_audit_events a ON a.auth_user_id = u.id
                  WHERE u.participant_id = p.id AND a.event_type = 'MOBILE_NUMBER_CHANGED') THEN 'PROFILE'
    WHEN EXISTS (SELECT 1 FROM auth_users u JOIN onboarding_progress o ON o.auth_user_id = u.id
                  WHERE u.participant_id = p.id
                    AND RIGHT(regexp_replace(COALESCE(o.step_data->'basicProfile'->>'mobileNumber', o.step_data->>'mobileNumber', ''), '\D', '', 'g'), 10) = p.mobile_number) THEN 'ONBOARDING'
    ELSE 'UNKNOWN'
  END
 WHERE p.mobile_source IS NULL AND p.mobile_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS contact_change_requests (
  id BIGSERIAL PRIMARY KEY,
  request_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('MOBILE', 'EMAIL')),
  new_value VARCHAR(255) NULL,
  new_value_masked VARCHAR(255) NOT NULL,
  code_hash CHAR(64) NULL,
  code_expires_at TIMESTAMPTZ NOT NULL,
  codes_sent SMALLINT NOT NULL DEFAULT 1 CHECK (codes_sent BETWEEN 0 AND 3),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'LOCKED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NULL,
  -- The code and the full contact are kept only while the change is pending.
  CONSTRAINT chk_contact_change_minimised CHECK (status = 'PENDING' OR (new_value IS NULL AND code_hash IS NULL)),
  CONSTRAINT chk_contact_change_short_expiry CHECK (code_expires_at <= last_sent_at + INTERVAL '15 minutes')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_contact_change_one_pending ON contact_change_requests (participant_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_contact_change_participant ON contact_change_requests (participant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bank_account_changes (
  id BIGSERIAL PRIMARY KEY,
  change_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
  status VARCHAR(12) NOT NULL CHECK (status IN ('WAITING', 'ACTIVE', 'CANCELLED', 'REFUSED')),
  new_account_masked VARCHAR(64) NOT NULL,
  new_ifsc VARCHAR(11) NOT NULL,
  new_blind_index CHAR(64) NOT NULL,
  new_account_encrypted JSONB NULL,
  previous_account_masked VARCHAR(64) NULL,
  previous_ifsc VARCHAR(11) NULL,
  bank_check_id UUID NULL REFERENCES bank_verification_requests(id) ON DELETE SET NULL,
  check_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  name_match_score INT NULL CHECK (name_match_score BETWEEN 0 AND 100),
  refusal_code VARCHAR(32) NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_at TIMESTAMPTZ NULL,
  activated_at TIMESTAMPTZ NULL,
  cancelled_at TIMESTAMPTZ NULL,
  activation_alerted_at TIMESTAMPTZ NULL,
  -- The waiting period is enforced here as well as in code.
  CONSTRAINT chk_bank_change_waiting_period CHECK (status = 'REFUSED' OR (effective_at IS NOT NULL AND effective_at >= requested_at + INTERVAL '24 hours')),
  CONSTRAINT chk_bank_change_activated_after_wait CHECK (activated_at IS NULL OR activated_at >= effective_at),
  -- The encrypted number is held here only while waiting; once in use it lives on the verification case.
  CONSTRAINT chk_bank_change_minimised CHECK (status = 'WAITING' OR new_account_encrypted IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_account_change_one_waiting ON bank_account_changes (participant_id) WHERE status = 'WAITING';
CREATE INDEX IF NOT EXISTS idx_bank_account_change_participant ON bank_account_changes (participant_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_bank_account_change_due ON bank_account_changes (effective_at) WHERE status = 'WAITING';
