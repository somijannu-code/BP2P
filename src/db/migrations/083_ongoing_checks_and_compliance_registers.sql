-- Phase 93 (additive): ongoing customer checks and compliance registers.
-- 1. customer_rescreening_runs / _results: every customer checked again when the sanctions list changes and at least
--    every 30 days. One run per list and cycle; one result per customer per run. Results are only added to: a run never
--    clears an earlier hit.
-- 2. kyc_refresh_declarations: what a customer told us when their KYC review came round, with the exact words shown.
-- 3. suspicious_activity_*: the restricted register (COMPLIANCE and ADMIN only). Nothing is filed from the platform.
--    Never part of a customer data export, message or customer page.
-- 4. outsourced_providers / _assessments: the register for paras 33 and 72. Only provider names and services that the
--    code can connect to are filled in; everything else stays "not recorded" until a person types it.

CREATE TABLE IF NOT EXISTS customer_rescreening_runs (
  id BIGSERIAL PRIMARY KEY,
  list_key CHAR(64) NOT NULL,
  list_version VARCHAR(200) NOT NULL,
  cycle_no INTEGER NOT NULL DEFAULT 1 CHECK (cycle_no >= 1),
  reason VARCHAR(16) NOT NULL CHECK (reason IN ('LIST_CHANGED', 'THIRTY_DAYS')),
  status VARCHAR(12) NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'STOPPED', 'COMPLETED', 'SUPERSEDED')),
  customers_total INTEGER NOT NULL DEFAULT 0,
  stop_reason TEXT NULL,
  lease_until TIMESTAMPTZ NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NULL,
  CONSTRAINT uq_customer_rescreening_cycle UNIQUE (list_key, cycle_no),
  CONSTRAINT chk_customer_rescreening_finished CHECK (status <> 'COMPLETED' OR finished_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_rescreening_open ON customer_rescreening_runs ((1)) WHERE status IN ('RUNNING', 'STOPPED');

CREATE TABLE IF NOT EXISTS customer_rescreening_results (
  id BIGSERIAL PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES customer_rescreening_runs(id) ON DELETE RESTRICT,
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  outcome VARCHAR(20) NOT NULL CHECK (outcome IN ('NO_MATCH', 'POSSIBLE_MATCH', 'ALREADY_REVIEWED', 'FAILED')),
  match_key CHAR(64) NULL,
  matches JSONB NOT NULL DEFAULT '[]'::jsonb,
  screened_name VARCHAR(400) NULL,
  case_id UUID NULL REFERENCES compliance_cases(id) ON DELETE RESTRICT,
  failure_reason VARCHAR(200) NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_rescreening_result UNIQUE (run_id, participant_id),
  CONSTRAINT chk_customer_rescreening_match CHECK (outcome NOT IN ('POSSIBLE_MATCH', 'ALREADY_REVIEWED') OR (match_key IS NOT NULL AND case_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_rescreening_results_customer ON customer_rescreening_results (participant_id, match_key);
CREATE INDEX IF NOT EXISTS idx_customer_rescreening_results_case ON customer_rescreening_results (case_id);

CREATE TABLE IF NOT EXISTS kyc_refresh_declarations (
  id BIGSERIAL PRIMARY KEY,
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  auth_user_id BIGINT NOT NULL,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('NOTHING_CHANGED', 'CHANGED')),
  declaration_version VARCHAR(20) NOT NULL,
  declaration_text TEXT NOT NULL,
  declaration_sha256 CHAR(64) NOT NULL,
  due_date_before DATE NOT NULL,
  risk_category VARCHAR(10) NOT NULL CHECK (risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(300) NULL,
  declared_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kyc_refresh_declarations_customer ON kyc_refresh_declarations (participant_id, declared_at DESC);

CREATE TABLE IF NOT EXISTS suspicious_activity_cases (
  id BIGSERIAL PRIMARY KEY,
  source VARCHAR(16) NOT NULL CHECK (source IN ('STAFF_CONCERN', 'INDICATOR')),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'WAITING_DECISION', 'CLOSED_NO_REPORT', 'REPORT_TO_FILE', 'REPORT_FILED')),
  concern TEXT NOT NULL CHECK (length(btrim(concern)) >= 10),
  loan_reference VARCHAR(64) NULL,
  indicator_key CHAR(64) NULL,
  submitted_by_user_id BIGINT NOT NULL,
  submitted_by_role VARCHAR(32) NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewer_user_id BIGINT NULL,
  proposed_outcome VARCHAR(20) NULL CHECK (proposed_outcome IN ('CLOSED_NO_REPORT', 'REPORT_TO_FILE')),
  proposed_grounds TEXT NULL,
  proposed_by_user_id BIGINT NULL,
  proposed_at TIMESTAMPTZ NULL,
  decided_by_user_id BIGINT NULL,
  decision_reason TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  filing_reference VARCHAR(100) NULL,
  filing_date DATE NULL,
  filing_recorded_by_user_id BIGINT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_suspicious_two_people CHECK (decided_by_user_id IS NULL OR decided_by_user_id <> proposed_by_user_id),
  CONSTRAINT chk_suspicious_proposal CHECK (status <> 'WAITING_DECISION' OR (proposed_outcome IS NOT NULL AND proposed_by_user_id IS NOT NULL AND length(btrim(COALESCE(proposed_grounds, ''))) >= 10)),
  CONSTRAINT chk_suspicious_decided CHECK (status NOT IN ('CLOSED_NO_REPORT', 'REPORT_TO_FILE', 'REPORT_FILED')
    OR (proposed_by_user_id IS NOT NULL AND decided_by_user_id IS NOT NULL AND length(btrim(COALESCE(decision_reason, ''))) >= 10)),
  CONSTRAINT chk_suspicious_filed CHECK (status <> 'REPORT_FILED' OR (filing_reference IS NOT NULL AND filing_date IS NOT NULL AND filing_recorded_by_user_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_suspicious_activity_status ON suspicious_activity_cases (status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS suspicious_activity_customers (
  case_id BIGINT NOT NULL REFERENCES suspicious_activity_cases(id) ON DELETE RESTRICT,
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  PRIMARY KEY (case_id, participant_id)
);

CREATE TABLE IF NOT EXISTS suspicious_activity_history (
  id BIGSERIAL PRIMARY KEY,
  case_id BIGINT NOT NULL REFERENCES suspicious_activity_cases(id) ON DELETE RESTRICT,
  action VARCHAR(24) NOT NULL,
  note TEXT NULL,
  actor_user_id BIGINT NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_suspicious_activity_history_case ON suspicious_activity_history (case_id, id);

-- A person looked at an automatic indicator: opened a case, or wrote why it is not suspicious.
CREATE TABLE IF NOT EXISTS suspicious_indicator_reviews (
  indicator_key CHAR(64) PRIMARY KEY,
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('CASE_OPENED', 'NOT_SUSPICIOUS')),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 10),
  case_id BIGINT NULL REFERENCES suspicious_activity_cases(id) ON DELETE RESTRICT,
  reviewed_by_user_id BIGINT NOT NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outsourced_providers (
  id BIGSERIAL PRIMARY KEY,
  provider_key VARCHAR(40) NULL UNIQUE,
  name VARCHAR(160) NOT NULL CHECK (length(btrim(name)) >= 2),
  service VARCHAR(300) NOT NULL CHECK (length(btrim(service)) >= 2),
  data_shared TEXT NULL,
  data_location VARCHAR(200) NULL,
  agreement_status VARCHAR(16) NOT NULL DEFAULT 'NOT_ON_FILE' CHECK (agreement_status IN ('NOT_ON_FILE', 'IN_DISCUSSION', 'SIGNED', 'ENDED')),
  agreement_reference VARCHAR(200) NULL,
  due_diligence_date DATE NULL,
  risk_rating VARCHAR(10) NULL CHECK (risk_rating IN ('LOW', 'MEDIUM', 'HIGH')),
  next_review_date DATE NULL,
  in_use BOOLEAN NULL,
  updated_by_user_id BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_outsourced_provider_signed CHECK (agreement_status <> 'SIGNED' OR length(btrim(COALESCE(agreement_reference, ''))) >= 3)
);

CREATE TABLE IF NOT EXISTS outsourced_provider_assessments (
  id BIGSERIAL PRIMARY KEY,
  provider_id BIGINT NOT NULL REFERENCES outsourced_providers(id) ON DELETE RESTRICT,
  assessment_year INTEGER NOT NULL CHECK (assessment_year BETWEEN 2020 AND 2100),
  pricing_kept_in_house BOOLEAN NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  findings TEXT NOT NULL CHECK (length(btrim(findings)) >= 10),
  status VARCHAR(16) NOT NULL DEFAULT 'WAITING_APPROVAL' CHECK (status IN ('WAITING_APPROVAL', 'APPROVED', 'REJECTED')),
  maker_user_id BIGINT NOT NULL,
  made_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checker_user_id BIGINT NULL,
  checker_reason TEXT NULL,
  checked_at TIMESTAMPTZ NULL,
  CONSTRAINT chk_provider_assessment_two_people CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id),
  CONSTRAINT chk_provider_assessment_decided CHECK (status = 'WAITING_APPROVAL' OR (checker_user_id IS NOT NULL AND checked_at IS NOT NULL AND length(btrim(COALESCE(checker_reason, ''))) >= 10)),
  -- Pricing decisions may not be outsourced, so an assessment that says otherwise can't be approved.
  CONSTRAINT chk_provider_assessment_pricing CHECK (status <> 'APPROVED' OR pricing_kept_in_house)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_assessment_year ON outsourced_provider_assessments (provider_id, assessment_year) WHERE status <> 'REJECTED';

-- Services the code can connect to. A row here does not say the service is in use or that an agreement exists.
INSERT INTO outsourced_providers (provider_key, name, service) VALUES
  ('deepvue', 'Deepvue', 'Identity checks: PAN, bank account, and the hosted DigiLocker and selfie steps'),
  ('digio', 'Digio', 'DigiLocker documents and selfie matching (alternative identity provider)'),
  ('neon', 'Neon', 'Database hosting (PostgreSQL)'),
  ('upstash', 'Upstash', 'Shared cache for sign-in sessions and rate limits (Redis)'),
  ('resend', 'Resend', 'Sending email'),
  ('oracle_cloud', 'Oracle Cloud Infrastructure', 'Server hosting')
ON CONFLICT (provider_key) DO NOTHING;
