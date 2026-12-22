-- Phase 82: sandbox email outbox (additive).
-- When no email provider is configured and the platform runs in the sandbox, outgoing emails are kept
-- here (body encrypted at rest) so staff can read what customers would have received. Never used in
-- production: the application refuses to write here unless FINANCIAL_ENVIRONMENT=sandbox and APP_ENV
-- is not production. Password-reset links and one-time codes are withheld before storage.
CREATE TABLE IF NOT EXISTS sandbox_email_outbox (
  id BIGSERIAL PRIMARY KEY,
  delivery_uuid VARCHAR(64) NOT NULL UNIQUE,
  participant_id BIGINT NULL,
  recipient_masked VARCHAR(255) NOT NULL,
  recipient_hash CHAR(64) NOT NULL,
  template_code VARCHAR(100) NOT NULL,
  subject VARCHAR(500) NULL,
  body_ciphertext_hex TEXT NOT NULL,
  body_iv_hex CHAR(24) NOT NULL,
  body_auth_tag_hex CHAR(32) NOT NULL,
  secrets_withheld BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  CONSTRAINT sandbox_email_outbox_retention CHECK (expires_at > created_at AND expires_at <= created_at + INTERVAL '31 days')
);
CREATE INDEX IF NOT EXISTS idx_sandbox_email_outbox_recipient ON sandbox_email_outbox (recipient_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sandbox_email_outbox_created ON sandbox_email_outbox (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sandbox_email_outbox_expires ON sandbox_email_outbox (expires_at);
