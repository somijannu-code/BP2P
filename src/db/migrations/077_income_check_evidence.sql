-- =============================================================================
-- Migration 077: evidence rules for staff income checks (additive; no value is lost)
--   1. income_verification_reviews (migration 072) gains what a check rests on: the documents, the period they
--      cover, a version per borrower, what the borrower had declared at the time, and when a check went out of
--      date. Facts can no longer change once written and a decision is written once. Reviews recorded before
--      this migration have no period, so they are kept as history but do not count as a checked income.
--   2. borrower_profiles.verified_monthly_income_paise: values with no such check behind them (typed by a
--      borrower or seeded) move to declared_monthly_income_paise; both old figures are kept in
--      income_reclassifications.
--   3. marketplace_listings.borrower_income_basis: whether the income band shown to lenders was declared by
--      the borrower or checked by staff, fixed when the listing is created.
-- =============================================================================

ALTER TABLE income_verification_reviews
  ADD COLUMN IF NOT EXISTS loan_request_id UUID REFERENCES borrower_loan_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER,
  -- Where the figure comes from. A consent-based bank-data provider can be added later; none exists today.
  ADD COLUMN IF NOT EXISTS source VARCHAR(32) NOT NULL DEFAULT 'STAFF_DOCUMENT_CHECK',
  ADD COLUMN IF NOT EXISTS basis VARCHAR(24),
  ADD COLUMN IF NOT EXISTS period_from DATE,
  ADD COLUMN IF NOT EXISTS period_to DATE,
  ADD COLUMN IF NOT EXISTS evidence JSONB,
  -- What the borrower had declared when the maker recorded the check; a later change makes the check out of date.
  ADD COLUMN IF NOT EXISTS declared_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS out_of_date_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS out_of_date_reason VARCHAR(40),
  ADD COLUMN IF NOT EXISTS before_evidence_rules BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE income_verification_reviews SET before_evidence_rules = TRUE WHERE evidence IS NULL AND NOT before_evidence_rules;
UPDATE income_verification_reviews r SET version = n.v
  FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY participant_id ORDER BY created_at, id) AS v FROM income_verification_reviews) n
 WHERE r.id = n.id AND r.version IS NULL;
ALTER TABLE income_verification_reviews ALTER COLUMN version SET NOT NULL;

ALTER TABLE income_verification_reviews DROP CONSTRAINT IF EXISTS chk_income_verif_evidence;
ALTER TABLE income_verification_reviews ADD CONSTRAINT chk_income_verif_evidence CHECK (
  before_evidence_rules OR (
    version > 0 AND source IN ('STAFF_DOCUMENT_CHECK', 'ACCOUNT_AGGREGATOR')
    AND basis IS NOT NULL AND basis IN ('PAYSLIPS', 'BANK_STATEMENT', 'ITR_FORM16')
    AND period_from IS NOT NULL AND period_to IS NOT NULL AND period_to >= period_from
    AND evidence IS NOT NULL AND jsonb_typeof(evidence) = 'array'
    AND length(btrim(maker_note)) >= 10));
ALTER TABLE income_verification_reviews DROP CONSTRAINT IF EXISTS chk_income_verif_decided;
ALTER TABLE income_verification_reviews ADD CONSTRAINT chk_income_verif_decided CHECK (
  before_evidence_rules
  OR (status = 'PENDING_CHECKER' AND checker_auth_user_id IS NULL AND decided_at IS NULL)
  OR (status <> 'PENDING_CHECKER' AND checker_auth_user_id IS NOT NULL AND decided_at IS NOT NULL
      AND checker_note IS NOT NULL AND length(btrim(checker_note)) >= 10));
-- One waiting check per borrower. Reviews from before this migration are outside this rule.
CREATE UNIQUE INDEX IF NOT EXISTS uq_income_verif_version ON income_verification_reviews (participant_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS uq_income_verif_one_pending ON income_verification_reviews (participant_id)
  WHERE status = 'PENDING_CHECKER' AND NOT before_evidence_rules;
CREATE INDEX IF NOT EXISTS idx_income_verif_loan_request ON income_verification_reviews (loan_request_id);

-- The recorded facts never change, a decision is written once, nothing is deleted.
CREATE OR REPLACE FUNCTION income_verification_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'INCOME_CHECK_APPEND_ONLY: income checks cannot be deleted';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.participant_id IS DISTINCT FROM OLD.participant_id
     OR NEW.version IS DISTINCT FROM OLD.version OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.basis IS DISTINCT FROM OLD.basis OR NEW.verification_method IS DISTINCT FROM OLD.verification_method
     OR NEW.verified_monthly_income_paise IS DISTINCT FROM OLD.verified_monthly_income_paise
     OR NEW.period_from IS DISTINCT FROM OLD.period_from OR NEW.period_to IS DISTINCT FROM OLD.period_to
     OR NEW.evidence IS DISTINCT FROM OLD.evidence OR NEW.declared_snapshot IS DISTINCT FROM OLD.declared_snapshot
     OR NEW.maker_auth_user_id IS DISTINCT FROM OLD.maker_auth_user_id OR NEW.maker_role IS DISTINCT FROM OLD.maker_role
     OR NEW.maker_note IS DISTINCT FROM OLD.maker_note OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.before_evidence_rules IS DISTINCT FROM OLD.before_evidence_rules THEN
    RAISE EXCEPTION 'INCOME_CHECK_APPEND_ONLY: a recorded income check cannot be changed; record a new one';
  END IF;
  IF OLD.status <> 'PENDING_CHECKER' AND (
       NEW.status IS DISTINCT FROM OLD.status OR NEW.checker_auth_user_id IS DISTINCT FROM OLD.checker_auth_user_id
       OR NEW.checker_role IS DISTINCT FROM OLD.checker_role OR NEW.checker_note IS DISTINCT FROM OLD.checker_note
       OR NEW.decided_at IS DISTINCT FROM OLD.decided_at) THEN
    RAISE EXCEPTION 'INCOME_CHECK_APPEND_ONLY: a decided income check cannot be decided again';
  END IF;
  IF OLD.out_of_date_at IS NOT NULL AND (NEW.out_of_date_at IS DISTINCT FROM OLD.out_of_date_at
       OR NEW.out_of_date_reason IS DISTINCT FROM OLD.out_of_date_reason) THEN
    RAISE EXCEPTION 'INCOME_CHECK_APPEND_ONLY: an out-of-date income check cannot be brought back';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_income_verification_append_only ON income_verification_reviews;
CREATE TRIGGER trg_income_verification_append_only BEFORE UPDATE OR DELETE ON income_verification_reviews
  FOR EACH ROW EXECUTE FUNCTION income_verification_append_only();

-- 2. Unchecked "verified" incomes become declared incomes. Old figures are kept as they were.
CREATE TABLE IF NOT EXISTS income_reclassifications (
  id BIGSERIAL PRIMARY KEY,
  participant_id BIGINT NOT NULL,
  previous_verified_paise BIGINT NOT NULL,
  previous_declared_paise BIGINT NULL,
  reason VARCHAR(60) NOT NULL DEFAULT 'NO_STAFF_CHECK_BEHIND_VALUE',
  moved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO income_reclassifications (participant_id, previous_verified_paise, previous_declared_paise)
SELECT bp.participant_id, bp.verified_monthly_income_paise, bp.declared_monthly_income_paise
  FROM borrower_profiles bp
 WHERE bp.verified_monthly_income_paise IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM income_verification_reviews c WHERE c.participant_id = bp.participant_id AND c.status = 'APPROVED' AND NOT c.before_evidence_rules);

UPDATE borrower_profiles bp
   SET declared_monthly_income_paise = COALESCE(bp.declared_monthly_income_paise, bp.verified_monthly_income_paise),
       verified_monthly_income_paise = NULL
 WHERE bp.verified_monthly_income_paise IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM income_verification_reviews c WHERE c.participant_id = bp.participant_id AND c.status = 'APPROVED' AND NOT c.before_evidence_rules);

UPDATE borrower_financial_profiles fp
   SET income_verification_status = 'SELF_DECLARED'
 WHERE fp.income_verification_status IN ('DOCUMENT_VERIFIED', 'BANK_STATEMENT_VERIFIED')
   AND NOT EXISTS (
     SELECT 1 FROM income_verification_reviews c JOIN auth_users u ON u.participant_id = c.participant_id
      WHERE u.id = fp.auth_user_id AND c.status = 'APPROVED' AND NOT c.before_evidence_rules);

-- 3. What lenders are told about the income band. Nothing listed before today was checked by staff.
ALTER TABLE marketplace_listings ADD COLUMN IF NOT EXISTS borrower_income_basis VARCHAR(24);
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_income_basis_check;
ALTER TABLE marketplace_listings ADD CONSTRAINT marketplace_listings_income_basis_check
  CHECK (borrower_income_basis IS NULL OR borrower_income_basis IN ('DECLARED', 'DOCUMENTS_CHECKED'));
UPDATE marketplace_listings SET borrower_income_basis = 'DECLARED'
 WHERE borrower_income_basis IS NULL AND borrower_income_bracket IS NOT NULL;

-- An industry worked out from the loan purpose is not the borrower's industry: listings whose borrower gave
-- neither a line of work nor an employer show no industry. (The purpose itself is unchanged.)
UPDATE marketplace_listings ml SET borrower_industry = NULL
 WHERE ml.loan_request_id IS NOT NULL AND ml.borrower_industry IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM borrower_financial_profiles fp
      WHERE fp.auth_user_id = ml.auth_user_id
        AND (NULLIF(btrim(fp.occupation_category), '') IS NOT NULL OR NULLIF(btrim(fp.employer_name), '') IS NOT NULL));
