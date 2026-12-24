-- =============================================================================
-- Migration 080 (Phase 91, additive): more on complaints (staff-only notes, status history, reopening,
-- deadlines, a Board report) on top of the message thread (073) and files (075);
-- "trouble paying" requests from borrowers; nominee claims recorded by staff.
-- RBI NBFC-P2P Directions 2025: complaints are resolved within one month (para 51), counted in the
-- quarterly return (para 75(3)) and reviewed by the Board with the Fair Practices Code (paras 49, 51).
-- Nothing here moves money, changes a repayment schedule or changes who owns a loan.
-- =============================================================================

-- 1. Complaints -------------------------------------------------------------------------------------------
ALTER TABLE grievance_tickets ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;
ALTER TABLE grievance_tickets ADD COLUMN IF NOT EXISTS reopen_count INTEGER NOT NULL DEFAULT 0;
-- The customer's answer to "did this solve your problem?" for the current resolution (NULL: not answered).
ALTER TABLE grievance_tickets ADD COLUMN IF NOT EXISTS customer_satisfied BOOLEAN;

-- The borrower form offered categories the table refused, so those complaints were never saved.
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_category_check;
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_category_check CHECK (
  category IN (
    'KYC_VERIFICATION', 'KYC_ONBOARDING', 'UNAUTHORIZED_DISCLOSURE', 'RECOVERY_HARASSMENT',
    'COLLECTIONS_CONDUCT', 'DISPUTED_CHARGES', 'ESCROW_DISBURSEMENT', 'REPAYMENT_ALLOCATION',
    'FRAUD_UNAUTHORIZED', 'DATA_PRIVACY_REQUEST', 'DATA_PRIVACY_DPDP', 'OTHER',
    'LOAN_APPLICATION', 'CREDIT_BUREAU', 'TECHNICAL_SUPPORT'
  )
);

-- One row each time a resolved complaint is reopened. The ticket's own resolved_at is always the CURRENT
-- resolution (NULL while open); earlier resolutions live here, so a past quarter's figures never change.
CREATE TABLE IF NOT EXISTS grievance_reopenings (
  id BIGSERIAL PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES grievance_tickets(id) ON DELETE CASCADE,
  previous_resolved_at TIMESTAMPTZ NOT NULL,
  previous_resolution_summary TEXT,
  reopened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reopened_by VARCHAR(10) NOT NULL CHECK (reopened_by IN ('CUSTOMER', 'STAFF', 'UNKNOWN')),
  reopened_by_user_id BIGINT,
  CONSTRAINT chk_grievance_reopened_after_resolved CHECK (reopened_at >= previous_resolved_at)
);
CREATE INDEX IF NOT EXISTS idx_grievance_reopenings_ticket ON grievance_reopenings (ticket_id, reopened_at);

-- The message thread (migration 073) also carries notes only staff can see, and the reason for a reopening.
ALTER TABLE grievance_messages ADD COLUMN IF NOT EXISTS kind VARCHAR(16) NOT NULL DEFAULT 'MESSAGE';
ALTER TABLE grievance_messages DROP CONSTRAINT IF EXISTS chk_grievance_message_kind;
ALTER TABLE grievance_messages ADD CONSTRAINT chk_grievance_message_kind
  CHECK (kind IN ('MESSAGE', 'INTERNAL_NOTE', 'REOPENED') AND (kind <> 'INTERNAL_NOTE' OR sender_kind = 'STAFF'));
UPDATE grievance_messages SET kind = 'REOPENED' WHERE kind = 'MESSAGE' AND message_text LIKE '[Reopened]%';

-- Complaints reopened before this migration kept their first resolved_at, even after a second resolution. Move
-- it into the history: reopened when the reopening message was written or, when staff
-- reopened it without one, when the audit log says so (the last update only if neither exists); resolved again when the audit log says so.
WITH reopened AS (
  SELECT t.id, t.status, t.resolved_at, t.resolution_summary, t.updated_at,
         (SELECT MAX(m.created_at) FROM grievance_messages m WHERE m.ticket_id = t.id AND m.kind = 'REOPENED' AND m.created_at >= t.resolved_at) AS message_at,
         (SELECT MAX(a.created_at) FROM audit_events a WHERE a.target_entity_id = t.id::text AND a.details ->> 'newStatus' = 'REOPENED' AND a.created_at >= t.resolved_at) AS audited_at
    FROM grievance_tickets t
   WHERE t.resolved_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM grievance_reopenings r WHERE r.ticket_id = t.id)
)
INSERT INTO grievance_reopenings (ticket_id, previous_resolved_at, previous_resolution_summary, reopened_at, reopened_by)
SELECT id, resolved_at, CASE WHEN status IN ('RESOLVED', 'CLOSED') THEN NULL ELSE resolution_summary END, COALESCE(GREATEST(message_at, audited_at), GREATEST(updated_at, resolved_at)), 'UNKNOWN'
  FROM reopened WHERE status NOT IN ('RESOLVED', 'CLOSED') OR message_at IS NOT NULL OR audited_at IS NOT NULL;
UPDATE grievance_tickets t
   SET reopen_count = 1,
       resolution_summary = CASE WHEN t.status IN ('RESOLVED', 'CLOSED') THEN t.resolution_summary END,
       resolved_at = CASE WHEN t.status IN ('RESOLVED', 'CLOSED') THEN COALESCE(
         (SELECT MIN(a.created_at) FROM audit_events a WHERE a.target_entity_id = t.id::text AND a.action_type = 'GRIEVANCE_UPDATED'
             AND a.details ->> 'newStatus' = 'RESOLVED' AND a.created_at >= r.reopened_at), GREATEST(t.updated_at, r.reopened_at)) END
  FROM grievance_reopenings r
 WHERE r.ticket_id = t.id AND r.reopened_by = 'UNKNOWN' AND t.reopen_count = 0;

-- Status changes, assignments and what the customer said about the resolution.
CREATE TABLE IF NOT EXISTS grievance_events (
  id BIGSERIAL PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES grievance_tickets(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('STATUS_CHANGE', 'ASSIGNED', 'FEEDBACK')),
  from_status VARCHAR(30),
  to_status VARCHAR(30),
  resolution_summary TEXT,
  satisfied BOOLEAN,
  assigned_to_user_id BIGINT,
  actor_user_id BIGINT,
  actor_role VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_grievance_events_ticket ON grievance_events (ticket_id, id);

-- Which deadline warnings staff have already been given, one per complaint, stage and day.
CREATE TABLE IF NOT EXISTS grievance_deadline_alerts (
  id BIGSERIAL PRIMARY KEY,
  ticket_id UUID NOT NULL REFERENCES grievance_tickets(id) ON DELETE CASCADE,
  stage VARCHAR(20) NOT NULL CHECK (stage IN ('ACK_LATE', 'DAY_20', 'DAY_25', 'DAY_28', 'PAST_MONTH')),
  business_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_grievance_deadline_alert UNIQUE (ticket_id, stage, business_date)
);

-- What Compliance writes for the Board report, and Board reviews recorded by a person. Never generated.
CREATE TABLE IF NOT EXISTS complaint_board_notes (
  id BIGSERIAL PRIMARY KEY,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('FAIR_PRACTICES', 'BOARD_REVIEW')),
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  note TEXT CHECK (note IS NULL OR length(note) <= 4000),
  meeting_date DATE,
  meeting_reference VARCHAR(120),
  author_user_id BIGINT NOT NULL,
  author_role VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_board_note_period CHECK (period_from <= period_to),
  CONSTRAINT chk_board_note_content CHECK (
    (kind = 'FAIR_PRACTICES' AND length(btrim(COALESCE(note, ''))) >= 10 AND meeting_date IS NULL AND meeting_reference IS NULL)
    OR (kind = 'BOARD_REVIEW' AND meeting_date IS NOT NULL AND length(btrim(COALESCE(meeting_reference, ''))) >= 2)
  )
);
CREATE INDEX IF NOT EXISTS idx_complaint_board_notes_period ON complaint_board_notes (period_to DESC, id DESC);

-- 2. "I'm having trouble paying" --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_help_requests (
  id BIGSERIAL PRIMARY KEY,
  reference VARCHAR(30) NOT NULL UNIQUE,
  borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
  reason VARCHAR(30) NOT NULL CHECK (reason IN ('LOST_JOB', 'LOWER_INCOME', 'ILLNESS', 'FAMILY_EMERGENCY', 'BUSINESS_SLOW', 'OTHER')),
  description TEXT NOT NULL CHECK (length(btrim(description)) >= 10 AND length(description) <= 4000),
  can_pay_paise BIGINT CHECK (can_pay_paise IS NULL OR can_pay_paise > 0),
  can_pay_on DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  contact_plan TEXT CHECK (contact_plan IS NULL OR length(contact_plan) <= 2000),
  promised_paise BIGINT CHECK (promised_paise IS NULL OR promised_paise > 0),
  promised_on DATE,
  first_reply_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  closed_by_user_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_payment_help_promise CHECK ((promised_paise IS NULL) = (promised_on IS NULL)),
  CONSTRAINT chk_payment_help_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_help_one_open_per_loan ON payment_help_requests (agreement_id) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_payment_help_status ON payment_help_requests (status, created_at);
CREATE INDEX IF NOT EXISTS idx_payment_help_borrower ON payment_help_requests (borrower_id, id DESC);

CREATE TABLE IF NOT EXISTS payment_help_messages (
  id BIGSERIAL PRIMARY KEY,
  request_id BIGINT NOT NULL REFERENCES payment_help_requests(id) ON DELETE CASCADE,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('CUSTOMER_MESSAGE', 'STAFF_REPLY', 'INTERNAL_NOTE', 'CONTACT_PLAN', 'PROMISE_TO_PAY', 'CLOSED')),
  body TEXT CHECK (body IS NULL OR length(body) <= 4000),
  promised_paise BIGINT CHECK (promised_paise IS NULL OR promised_paise > 0),
  promised_on DATE,
  author_user_id BIGINT,
  author_role VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_help_messages_request ON payment_help_messages (request_id, id);

-- 3. Nominee claims ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS nominee_claims (
  id BIGSERIAL PRIMARY KEY,
  reference VARCHAR(30) NOT NULL UNIQUE,
  lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  claimant_name VARCHAR(150) NOT NULL,
  claimant_contact VARCHAR(150) NOT NULL,
  claimant_relationship VARCHAR(60) NOT NULL,
  date_of_death DATE NOT NULL,
  -- The nominee on file when the claim was recorded, so a later change is visible.
  nominee_name_on_file VARCHAR(255),
  nominee_relationship_on_file VARCHAR(100),
  nominee_contact_on_file VARCHAR(150),
  documents_received TEXT[] NOT NULL DEFAULT '{}',
  status VARCHAR(16) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED')),
  recorded_by_user_id BIGINT NOT NULL,
  recorded_by_role VARCHAR(32) NOT NULL,
  sent_for_review_by_user_id BIGINT,
  sent_for_review_at TIMESTAMPTZ,
  decided_by_user_id BIGINT,
  decided_by_role VARCHAR(32),
  decision_reason TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_nominee_claim_two_people CHECK (
    decided_by_user_id IS NULL OR (decided_by_user_id <> recorded_by_user_id AND decided_by_user_id IS DISTINCT FROM sent_for_review_by_user_id)),
  CONSTRAINT chk_nominee_claim_decision CHECK (
    (status IN ('ACCEPTED', 'REJECTED')) = (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL AND length(btrim(COALESCE(decision_reason, ''))) >= 10))
);
CREATE INDEX IF NOT EXISTS idx_nominee_claims_lender ON nominee_claims (lender_id, status);

CREATE TABLE IF NOT EXISTS nominee_claim_events (
  id BIGSERIAL PRIMARY KEY,
  claim_id BIGINT NOT NULL REFERENCES nominee_claims(id) ON DELETE CASCADE,
  kind VARCHAR(20) NOT NULL CHECK (kind IN ('RECORDED', 'DOCUMENTS', 'NOTE', 'FILES', 'SENT_FOR_REVIEW', 'SENT_BACK', 'ACCEPTED', 'REJECTED')),
  body TEXT CHECK (body IS NULL OR length(body) <= 4000),
  author_user_id BIGINT NOT NULL,
  author_role VARCHAR(32) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nominee_claim_events_claim ON nominee_claim_events (claim_id, id);

-- Files a borrower or staff attach to a request: encrypted the same way as complaint files (migration 075).
CREATE TABLE IF NOT EXISTS payment_help_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id BIGINT NOT NULL REFERENCES payment_help_messages(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  plaintext_bytes INTEGER NOT NULL CHECK (plaintext_bytes > 0),
  plaintext_sha256 CHAR(64) NOT NULL,
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  key_label VARCHAR(64) NOT NULL,
  malware_scan_status VARCHAR(24) NOT NULL CHECK (malware_scan_status IN ('CLEAN', 'SKIPPED', 'QUARANTINED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_payment_help_attachments_message ON payment_help_attachments (message_id);

-- Copies of the claimant's documents, stored the same way; each belongs to the history entry it was added with.
CREATE TABLE IF NOT EXISTS nominee_claim_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id BIGINT NOT NULL REFERENCES nominee_claim_events(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  plaintext_bytes INTEGER NOT NULL CHECK (plaintext_bytes > 0),
  plaintext_sha256 CHAR(64) NOT NULL,
  ciphertext BYTEA NOT NULL,
  iv BYTEA NOT NULL,
  auth_tag BYTEA NOT NULL,
  key_label VARCHAR(64) NOT NULL,
  malware_scan_status VARCHAR(24) NOT NULL CHECK (malware_scan_status IN ('CLEAN', 'SKIPPED', 'QUARANTINED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_nominee_claim_attachments_event ON nominee_claim_attachments (event_id);

-- 4. Case history cannot be rewritten: no edits; rows go only when the whole case is removed ---------------
CREATE OR REPLACE FUNCTION prevent_case_history_change() RETURNS trigger AS $$
DECLARE parent_exists BOOLEAN;
BEGIN
  IF TG_OP = 'DELETE' AND TG_NARGS = 2 THEN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id = ($1).%I)', TG_ARGV[0], TG_ARGV[1]) INTO parent_exists USING OLD;
    IF NOT parent_exists THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'CASE_HISTORY_APPEND_ONLY: this history cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_grievance_events_append_only ON grievance_events;
CREATE TRIGGER trg_grievance_events_append_only BEFORE UPDATE OR DELETE ON grievance_events
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change('grievance_tickets', 'ticket_id');
-- Complaint messages: what was written cannot be changed (removing a login still clears its id, as 073 set up).
CREATE OR REPLACE FUNCTION prevent_grievance_message_edit() RETURNS trigger AS $$
BEGIN
  IF NEW.message_text IS DISTINCT FROM OLD.message_text OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.ticket_id IS DISTINCT FROM OLD.ticket_id
     OR NEW.sender_kind IS DISTINCT FROM OLD.sender_kind OR NEW.sender_role IS DISTINCT FROM OLD.sender_role OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'CASE_HISTORY_APPEND_ONLY: a complaint message cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_grievance_messages_no_edit ON grievance_messages;
CREATE TRIGGER trg_grievance_messages_no_edit BEFORE UPDATE ON grievance_messages
  FOR EACH ROW EXECUTE FUNCTION prevent_grievance_message_edit();
DROP TRIGGER IF EXISTS trg_grievance_reopenings_append_only ON grievance_reopenings;
CREATE TRIGGER trg_grievance_reopenings_append_only BEFORE UPDATE OR DELETE ON grievance_reopenings
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change('grievance_tickets', 'ticket_id');
DROP TRIGGER IF EXISTS trg_complaint_board_notes_append_only ON complaint_board_notes;
CREATE TRIGGER trg_complaint_board_notes_append_only BEFORE UPDATE OR DELETE ON complaint_board_notes
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change();
DROP TRIGGER IF EXISTS trg_payment_help_messages_append_only ON payment_help_messages;
CREATE TRIGGER trg_payment_help_messages_append_only BEFORE UPDATE OR DELETE ON payment_help_messages
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change('payment_help_requests', 'request_id');
DROP TRIGGER IF EXISTS trg_nominee_claim_events_append_only ON nominee_claim_events;
CREATE TRIGGER trg_nominee_claim_events_append_only BEFORE UPDATE OR DELETE ON nominee_claim_events
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change('nominee_claims', 'claim_id');
DROP TRIGGER IF EXISTS trg_nominee_claim_attachments_append_only ON nominee_claim_attachments;
CREATE TRIGGER trg_nominee_claim_attachments_append_only BEFORE UPDATE OR DELETE ON nominee_claim_attachments
  FOR EACH ROW EXECUTE FUNCTION prevent_case_history_change('nominee_claim_events', 'event_id');
