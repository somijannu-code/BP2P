-- =============================================================================
-- Migration 003: P2P Participant Subledger, Servicing & Transactional Outbox
-- Domain: Servicing, Collections, Idempotency Guards, Event Outbox
-- Currency Standard: All monetary amounts in BIGINT integer PAISE (1 INR = 100 Paise)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Domain G: Loan Servicing & Repayment Allocations
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS repayment_schedules (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    installment_number INT NOT NULL CHECK (installment_number >= 1),
    due_date DATE NOT NULL,
    principal_due_paise BIGINT NOT NULL CHECK (principal_due_paise >= 0),
    interest_due_paise BIGINT NOT NULL CHECK (interest_due_paise >= 0),
    total_installment_paise BIGINT NOT NULL CHECK (total_installment_paise > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PRESENTED', 'PAID', 'PARTIALLY_PAID', 'OVERDUE')),
    paid_date DATE,
    principal_paid_paise BIGINT NOT NULL DEFAULT 0,
    interest_paid_paise BIGINT NOT NULL DEFAULT 0,
    penal_charges_paid_paise BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_loan_installment UNIQUE (loan_id, installment_number)
);

CREATE TABLE IF NOT EXISTS repayments (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    installment_id BIGINT REFERENCES repayment_schedules(id),
    amount_realized_paise BIGINT NOT NULL CHECK (amount_realized_paise > 0),
    payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('ENACH_AUTOPAY', 'UPI_AUTOPAY', 'NETBANKING_DIRECT', 'MANUAL_RECOVERY')),
    bank_utr VARCHAR(64) NOT NULL UNIQUE,
    settled_in_escrow_2_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fineract_repayment_id BIGINT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS repayment_allocations (
    id BIGSERIAL PRIMARY KEY,
    repayment_id BIGINT NOT NULL REFERENCES repayments(id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    principal_share_paise BIGINT NOT NULL CHECK (principal_share_paise >= 0),
    interest_share_paise BIGINT NOT NULL CHECK (interest_share_paise >= 0),
    platform_fee_paise BIGINT NOT NULL CHECK (platform_fee_paise >= 0),
    tds_deducted_paise BIGINT NOT NULL DEFAULT 0 CHECK (tds_deducted_paise >= 0),
    net_payout_to_lender_paise BIGINT NOT NULL CHECK (net_payout_to_lender_paise >= 0),
    payout_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (payout_status IN ('PENDING', 'PROCESSING', 'PAID_TO_LENDER', 'REINVESTED_IN_ESCROW_1')),
    payout_utr VARCHAR(64),
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_repayment_lender UNIQUE (repayment_id, lender_id)
);

CREATE TABLE IF NOT EXISTS delinquency_cases (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    current_dpd INT NOT NULL DEFAULT 0 CHECK (current_dpd >= 0),
    classification VARCHAR(20) NOT NULL DEFAULT 'CURRENT'
        CHECK (classification IN ('CURRENT', 'SMA_0', 'SMA_1', 'SMA_2', 'NPA', 'WRITTEN_OFF')),
    total_overdue_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_overdue_paise >= 0),
    last_payment_date DATE,
    assigned_recovery_agent_id BIGINT,
    legal_notice_issued BOOLEAN NOT NULL DEFAULT FALSE,
    legal_notice_date DATE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- Domain J & K: Idempotency, Transactional Outbox & Audit Logging
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS idempotency_keys (
    key VARCHAR(64) PRIMARY KEY,
    user_id BIGINT,
    endpoint VARCHAR(255) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    response_status INT NOT NULL,
    response_body JSONB NOT NULL,
    locked_until TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transactional_outbox (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL UNIQUE,       -- UUIDv4 event identifier
    event_type VARCHAR(100) NOT NULL,          -- e.g. 'LOAN.FULLY_COMMITTED', 'REPAYMENT.REALIZED'
    aggregate_type VARCHAR(50) NOT NULL,       -- e.g. 'LOAN', 'REPAYMENT', 'ESCROW'
    aggregate_id VARCHAR(64) NOT NULL,         -- Primary key of aggregate
    payload JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' 
        CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED', 'DEAD_LETTER')),
    retry_count INT NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS audit_events (
    id BIGSERIAL PRIMARY KEY,
    actor_id BIGINT,
    actor_role VARCHAR(50) NOT NULL,
    action_type VARCHAR(100) NOT NULL,
    target_entity_type VARCHAR(50) NOT NULL,
    target_entity_id VARCHAR(64) NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    user_agent TEXT,
    previous_state_hash VARCHAR(64),
    new_state_hash VARCHAR(64),
    details JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_repayment_schedules_loan ON repayment_schedules(loan_id, status);
CREATE INDEX IF NOT EXISTS idx_repayment_allocations_lender ON repayment_allocations(lender_id);
CREATE INDEX IF NOT EXISTS idx_delinquency_cases_dpd ON delinquency_cases(current_dpd, classification);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON transactional_outbox(status, created_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_audit_events_actor ON audit_events(actor_id, action_type);
