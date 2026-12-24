-- Phase 95 (additive): follow-up log for overdue loans, and an index for the staff search.
--   1. p2p_collection_contacts: one row per contact a staff member had (or tried to have) with a borrower about an
--      overdue loan: when, how, what came of it, their own note, any promise to pay, and the next step.
--      Rows are never changed or deleted. Whether a promise was kept is worked out from recorded repayments, not stored.
--      Contact hours are 08:00 to 19:00 India time (RBI fair practices on recovery); the table refuses anything else.
--   2. Case ownership uses the existing p2p_servicing_cases.assigned_to_user_id.
--   3. Mobile numbers are looked up by their ten digits.

CREATE TABLE IF NOT EXISTS p2p_collection_contacts (
  id BIGSERIAL PRIMARY KEY,
  request_id UUID NOT NULL UNIQUE,
  case_id BIGINT NOT NULL REFERENCES p2p_servicing_cases(id) ON DELETE RESTRICT,
  agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
  contacted_at TIMESTAMPTZ NOT NULL,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('PHONE', 'EMAIL', 'MESSAGE', 'LETTER', 'MEETING')),
  outcome VARCHAR(32) NOT NULL CHECK (outcome IN ('SPOKE', 'PROMISED_TO_PAY', 'NO_ANSWER', 'ASKED_TO_CALL_LATER', 'SAYS_ALREADY_PAID', 'DISPUTES_AMOUNT', 'CANNOT_PAY_NOW', 'WRONG_CONTACT')),
  note TEXT NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 1000),
  promise_amount_paise BIGINT NULL CHECK (promise_amount_paise IS NULL OR promise_amount_paise > 0),
  promise_date DATE NULL,
  next_action_date DATE NULL,
  logged_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
  logged_by_role VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_collection_contact_hours CHECK (((contacted_at AT TIME ZONE 'Asia/Kolkata')::time) BETWEEN TIME '08:00' AND TIME '19:00'),
  CONSTRAINT chk_collection_contact_promise CHECK (
    (outcome = 'PROMISED_TO_PAY' AND promise_amount_paise IS NOT NULL AND promise_date IS NOT NULL)
    OR (outcome <> 'PROMISED_TO_PAY' AND promise_amount_paise IS NULL AND promise_date IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_collection_contacts_case ON p2p_collection_contacts (case_id, contacted_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_collection_contacts_promises ON p2p_collection_contacts (case_id, promise_date) WHERE promise_date IS NOT NULL;

CREATE OR REPLACE FUNCTION prevent_p2p_collection_contacts_change() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'COLLECTION_CONTACT_IMMUTABLE: a logged contact cannot be changed or deleted. Log a new one instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_p2p_collection_contacts_immutable ON p2p_collection_contacts;
CREATE TRIGGER trg_p2p_collection_contacts_immutable BEFORE UPDATE OR DELETE ON p2p_collection_contacts
  FOR EACH ROW EXECUTE FUNCTION prevent_p2p_collection_contacts_change();

CREATE INDEX IF NOT EXISTS idx_p2p_servicing_cases_assigned ON p2p_servicing_cases (assigned_to_user_id) WHERE assigned_to_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_participants_mobile_digits ON participants ((right(regexp_replace(mobile_number, '\D', '', 'g'), 10)));
