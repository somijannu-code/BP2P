-- Phase 97 (additive).
-- 1. home_ministry_list_loads / _confirmations: the UAPA First and Fourth Schedules are published by the Home Ministry on
--    its website, not as a data file. One person copies the names in, a different person approves them, and only then do
--    they replace the MHA_UAPA entries used for checks. A confirmation records that someone compared the website with the
--    loaded list and found no change; it is what keeps the list "checked in the last 24 hours".
-- 2. customer_onboarding_applications: when the KYC risk level was worked out, from what, and by which rules. Until now
--    every customer carried the column default 'LOW' although nobody had worked it out. Existing values are left alone; an
--    empty kyc_risk_assessed_at is what says "never worked out".

CREATE TABLE IF NOT EXISTS home_ministry_list_loads (
  id BIGSERIAL PRIMARY KEY,
  status VARCHAR(12) NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
  entries JSONB NOT NULL,
  individuals INTEGER NOT NULL CHECK (individuals > 0),
  organisations INTEGER NOT NULL CHECK (organisations > 0),
  checksum CHAR(64) NOT NULL,
  submitted_by_user_id BIGINT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by_user_id BIGINT NULL,
  decision_reason TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  CONSTRAINT chk_home_ministry_two_people CHECK (status NOT IN ('APPROVED', 'REJECTED') OR (decided_by_user_id IS NOT NULL AND decided_by_user_id <> submitted_by_user_id)),
  CONSTRAINT chk_home_ministry_decided CHECK (status NOT IN ('APPROVED', 'REJECTED') OR (decided_at IS NOT NULL AND length(btrim(COALESCE(decision_reason, ''))) >= 10))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_home_ministry_waiting ON home_ministry_list_loads ((1)) WHERE status = 'WAITING';

CREATE TABLE IF NOT EXISTS home_ministry_list_confirmations (
  id BIGSERIAL PRIMARY KEY,
  load_id BIGINT NOT NULL REFERENCES home_ministry_list_loads(id) ON DELETE RESTRICT,
  individuals INTEGER NOT NULL,
  organisations INTEGER NOT NULL,
  confirmed_by_user_id BIGINT NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE customer_onboarding_applications ADD COLUMN IF NOT EXISTS kyc_risk_assessed_at TIMESTAMPTZ NULL;
ALTER TABLE customer_onboarding_applications ADD COLUMN IF NOT EXISTS kyc_risk_factors JSONB NULL;
ALTER TABLE customer_onboarding_applications ADD COLUMN IF NOT EXISTS kyc_risk_rule_version VARCHAR(60) NULL;

-- 3. The 2026 Integrated Ombudsman Scheme replaced the 2021 one on 1 July 2026. Migration 008 is applied and must not be
--    edited, so the note it saved is corrected here.
UPDATE grievance_governance_config
   SET ombudsman_scheme_notes = replace(ombudsman_scheme_notes, 'Integrated Ombudsman Scheme, 2021', 'Integrated Ombudsman Scheme, 2026')
 WHERE ombudsman_scheme_notes LIKE '%Integrated Ombudsman Scheme, 2021%';
