-- =============================================================================
-- Migration 047: General-ledger integrity + escrow postings (Phase 65G)
--  * Every journal entry must balance (debits = credits = total_amount_paise), checked by the
--    database at COMMIT (deferred constraint trigger) — not only by application code.
--  * Posted journals are immutable: lines can never change or be deleted; an entry can only be
--    flagged reversed (corrections are made with a reversing entry, never by editing).
--  * Entries record the environment (SANDBOX / PRODUCTION) and the Indian business date.
--  * New liability 2003: borrower fee withheld in the Lenders' Escrow pending settlement.
-- =============================================================================

ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS environment VARCHAR(12)
    CHECK (environment IS NULL OR environment IN ('SANDBOX', 'PRODUCTION'));

INSERT INTO ledger_accounts (account_code, account_name, account_type, description) VALUES
('2003', 'Borrower Fee Withheld in Escrow 1', 'LIABILITY',
 'Origination fee deducted from a disbursement and still held in the Lenders'' Escrow pending settlement to the platform account')
ON CONFLICT (account_code) DO NOTHING;

CREATE OR REPLACE FUNCTION assert_journal_entry_balanced() RETURNS trigger AS $$
DECLARE
  eid BIGINT := COALESCE(NEW.entry_id, OLD.entry_id);
  dr BIGINT; cr BIGINT; total BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'DEBIT'), 0),
         COALESCE(SUM(amount_paise) FILTER (WHERE direction = 'CREDIT'), 0)
    INTO dr, cr FROM journal_lines WHERE entry_id = eid;
  SELECT total_amount_paise INTO total FROM journal_entries WHERE id = eid;
  IF dr <> cr OR dr <> total THEN
    RAISE EXCEPTION 'JOURNAL_UNBALANCED: entry % has debits % and credits % (total %)', eid, dr, cr, total;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_journal_lines_balanced ON journal_lines;
CREATE CONSTRAINT TRIGGER trg_journal_lines_balanced AFTER INSERT ON journal_lines
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

CREATE OR REPLACE FUNCTION prevent_journal_line_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'JOURNAL_IMMUTABLE: journal lines cannot be changed or deleted; post a reversing entry';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON journal_lines;
CREATE TRIGGER trg_journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_journal_line_mutation();

CREATE OR REPLACE FUNCTION restrict_journal_entry_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'JOURNAL_IMMUTABLE: journal entries cannot be deleted; post a reversing entry';
  END IF;
  -- Only the reversal flag / link may change, and only from not-reversed to reversed.
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.transaction_uuid IS DISTINCT FROM OLD.transaction_uuid
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR NEW.source_event_type IS DISTINCT FROM OLD.source_event_type
     OR NEW.source_event_ref IS DISTINCT FROM OLD.source_event_ref OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
     OR NEW.description IS DISTINCT FROM OLD.description OR NEW.total_amount_paise IS DISTINCT FROM OLD.total_amount_paise
     OR NEW.posted_by_user_id IS DISTINCT FROM OLD.posted_by_user_id OR NEW.environment IS DISTINCT FROM OLD.environment
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.is_reversed = TRUE AND NEW.is_reversed = FALSE) THEN
    RAISE EXCEPTION 'JOURNAL_IMMUTABLE: posted journal entry % cannot be edited; post a reversing entry', OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_journal_entries_immutable ON journal_entries;
CREATE TRIGGER trg_journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
    FOR EACH ROW EXECUTE FUNCTION restrict_journal_entry_mutation();
