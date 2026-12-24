-- Phase 92 (additive): staff invitations, two-person approval and customer account blocks.
-- 1. staff_change_requests: one row per change that needs a second person (new staff member, role change,
--    reactivation, authenticator reset, system setting, lifting a customer block). The requester and the
--    person the change is about can never decide it. Open for 7 days.
-- 2. staff_setup_links: single-use set-up links (24 hours) for a new staff member, or for a colleague whose
--    authenticator was reset. Only the SHA-256 of the link's token is stored; the new authenticator key is
--    encrypted (AES-256-GCM) until the person confirms it with a code.
-- 3. customer_account_blocks: blocks on a customer's account, with their history. A block never touches the
--    participant's status, loans, repayments, payouts, statements, complaints or data requests.
CREATE TABLE IF NOT EXISTS staff_change_requests (
  id BIGSERIAL PRIMARY KEY,
  request_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  kind VARCHAR(32) NOT NULL CHECK (kind IN ('STAFF_INVITE', 'STAFF_ROLE_CHANGE', 'STAFF_REACTIVATE',
                                            'AUTHENTICATOR_RESET', 'SYSTEM_SETTING', 'CUSTOMER_UNBLOCK')),
  subject_key VARCHAR(300) NOT NULL,
  target_auth_user_id BIGINT NULL,
  target_participant_id BIGINT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED')),
  requested_by_user_id BIGINT NOT NULL,
  requested_by_role VARCHAR(32) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  decided_by_user_id BIGINT NULL,
  decided_by_role VARCHAR(32) NULL,
  decision_reason TEXT NULL,
  decided_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_staff_change_requests_reason CHECK (length(btrim(reason)) >= 10),
  CONSTRAINT chk_staff_change_requests_two_people CHECK (
    decided_by_user_id IS NULL OR (
      decided_by_user_id <> requested_by_user_id
      AND (target_auth_user_id IS NULL OR decided_by_user_id <> target_auth_user_id)
    )
  ),
  CONSTRAINT chk_staff_change_requests_decision CHECK (
    status NOT IN ('APPROVED', 'REJECTED')
    OR (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL AND length(btrim(COALESCE(decision_reason, ''))) >= 10)
  )
);
CREATE INDEX IF NOT EXISTS idx_staff_change_requests_status ON staff_change_requests (status, requested_at DESC);
-- One open request per subject: a second one cannot be used to hide or race the first.
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_change_requests_open ON staff_change_requests (kind, subject_key) WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS staff_setup_links (
  id BIGSERIAL PRIMARY KEY,
  purpose VARCHAR(24) NOT NULL CHECK (purpose IN ('NEW_STAFF', 'AUTHENTICATOR_RESET')),
  change_request_id BIGINT NOT NULL UNIQUE REFERENCES staff_change_requests(id) ON DELETE RESTRICT,
  auth_user_id BIGINT NULL,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(80) NULL,
  role VARCHAR(32) NOT NULL CHECK (role NOT IN ('BORROWER', 'LENDER')),
  status VARCHAR(16) NOT NULL DEFAULT 'READY' CHECK (status IN ('READY', 'SENT', 'USED', 'CANCELLED')),
  requested_by_user_id BIGINT NOT NULL,
  token_hash CHAR(64) NULL UNIQUE,
  key_ciphertext_hex TEXT NULL,
  key_iv_hex VARCHAR(64) NULL,
  key_auth_tag_hex VARCHAR(64) NULL,
  expires_at TIMESTAMPTZ NULL,
  send_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  send_count INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ NULL,
  cancelled_at TIMESTAMPTZ NULL,
  cancelled_by_user_id BIGINT NULL,
  cancel_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_staff_setup_links_target CHECK (purpose <> 'AUTHENTICATOR_RESET' OR auth_user_id IS NOT NULL),
  CONSTRAINT chk_staff_setup_links_live CHECK (status <> 'SENT' OR (token_hash IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_setup_links_open ON staff_setup_links (purpose, lower(email)) WHERE status IN ('READY', 'SENT');

CREATE TABLE IF NOT EXISTS customer_account_blocks (
  id BIGSERIAL PRIMARY KEY,
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
  level VARCHAR(24) NOT NULL CHECK (level IN ('NO_NEW_BUSINESS', 'NO_SIGN_IN')),
  category VARCHAR(32) NOT NULL CHECK (category IN ('CUSTOMER_ASKED', 'ACCOUNT_TAKEOVER', 'IDENTITY_CONCERN', 'DECEASED',
                                                    'OTHER', 'SUSPICIOUS_ACTIVITY', 'AUTHORITY_ORDER')),
  reason TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REPLACED', 'LIFTED')),
  blocked_by_user_id BIGINT NOT NULL,
  blocked_by_role VARCHAR(32) NOT NULL,
  blocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ NULL,
  ended_by_user_id BIGINT NULL,
  end_change_request_id BIGINT NULL REFERENCES staff_change_requests(id) ON DELETE RESTRICT,
  CONSTRAINT chk_customer_account_blocks_reason CHECK (length(btrim(reason)) >= 10),
  -- A block is lifted only through an approved request.
  CONSTRAINT chk_customer_account_blocks_lift CHECK (status <> 'LIFTED' OR (end_change_request_id IS NOT NULL AND ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_account_blocks_active ON customer_account_blocks (participant_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_customer_account_blocks_participant ON customer_account_blocks (participant_id, blocked_at DESC);
