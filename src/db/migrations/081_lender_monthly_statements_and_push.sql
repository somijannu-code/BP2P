-- Phase 94 (additive): monthly lender statements, and phone (web push) notifications a customer switches on.

-- One row per lender and month, written once by the LENDER_MONTHLY_STATEMENTS job and never rewritten, so a statement a
-- lender has already downloaded cannot change later. `figures` holds the numbers as they were shown on the lender's own
-- screens that day (paise as text). Loan numbers and amounts only: no names and no account numbers.
CREATE TABLE IF NOT EXISTS lender_monthly_statements (
  id BIGSERIAL PRIMARY KEY,
  statement_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  statement_month CHAR(7) NOT NULL CHECK (statement_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  made_on DATE NOT NULL,
  figures JSONB NOT NULL,
  created_by VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lender_monthly_statement UNIQUE (lender_id, statement_month)
);

-- A browser that a signed-in borrower or lender allowed to receive notifications. Belongs to one login; deleted when that
-- login turns it off or signs out on that browser, and when the push service says the address no longer exists. The endpoint is
-- stored encrypted with a keyed fingerprint for lookup, because anyone holding it could tell when the customer is messaged.
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  session_id VARCHAR(128) NULL,
  endpoint_encrypted TEXT NOT NULL,
  endpoint_fingerprint VARCHAR(128) NOT NULL UNIQUE,
  p256dh VARCHAR(120) NOT NULL,
  auth_secret_encrypted TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_sent_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_user ON web_push_subscriptions (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_session ON web_push_subscriptions (session_id) WHERE session_id IS NOT NULL;
