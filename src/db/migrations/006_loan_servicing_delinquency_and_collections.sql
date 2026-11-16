-- =============================================================================
-- Migration 006: Loan Servicing, Delinquency, Collections & Settlement
-- Engine: PostgreSQL 16 / WebAssembly PGlite
-- Conforms to: RBI NBFC-P2P Directions, Fair Practices Code, and Model A Invariants
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Loan Servicing Accounts & State Machine
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loan_servicing_accounts (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    account_number VARCHAR(50) NOT NULL UNIQUE,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_ACTIVATION'
        CHECK (status IN (
            'PENDING_ACTIVATION',
            'ACTIVE',
            'REPAYMENT_IN_PROGRESS',
            'OVERDUE',
            'DELINQUENT',
            'RECOVERY_IN_PROGRESS',
            'SETTLED',
            'CLOSED',
            'CANCELLED',
            'ON_HOLD'
        )),
    disbursed_at TIMESTAMP WITH TIME ZONE,
    activated_at TIMESTAMP WITH TIME ZONE,
    current_principal_outstanding_paise BIGINT NOT NULL CHECK (current_principal_outstanding_paise >= 0),
    current_interest_outstanding_paise BIGINT NOT NULL DEFAULT 0 CHECK (current_interest_outstanding_paise >= 0),
    total_principal_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_principal_paid_paise >= 0),
    total_interest_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_interest_paid_paise >= 0),
    total_charges_paid_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_charges_paid_paise >= 0),
    current_dpd INT NOT NULL DEFAULT 0 CHECK (current_dpd >= 0),
    dpd_bucket VARCHAR(20) NOT NULL DEFAULT 'CURRENT'
        CHECK (dpd_bucket IN ('CURRENT', 'SMA_0', 'SMA_1', 'SMA_2', 'NPA_PROXY')),
    next_installment_due_date DATE,
    next_installment_amount_paise BIGINT DEFAULT 0,
    closed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS loan_servicing_events (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    previous_status VARCHAR(30) NOT NULL,
    new_status VARCHAR(30) NOT NULL,
    actor_id VARCHAR(50) NOT NULL DEFAULT 'SYSTEM',
    actor_role VARCHAR(50) NOT NULL DEFAULT 'SERVICING_ENGINE',
    reason TEXT NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    payload_json JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 2. Repayment Allocations (Waterfalls & Component Breakdown)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS repayment_allocation_events (
    id BIGSERIAL PRIMARY KEY,
    allocation_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    installment_id BIGINT REFERENCES repayment_schedules(id) ON DELETE RESTRICT,
    provider_transaction_id VARCHAR(100),
    payment_amount_paise BIGINT NOT NULL CHECK (payment_amount_paise > 0),
    allocated_charges_paise BIGINT NOT NULL DEFAULT 0 CHECK (allocated_charges_paise >= 0),
    allocated_interest_paise BIGINT NOT NULL DEFAULT 0 CHECK (allocated_interest_paise >= 0),
    allocated_principal_paise BIGINT NOT NULL DEFAULT 0 CHECK (allocated_principal_paise >= 0),
    unallocated_remainder_paise BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_remainder_paise >= 0),
    balance_before_paise BIGINT NOT NULL,
    balance_after_paise BIGINT NOT NULL,
    waterfall_rule_version VARCHAR(20) NOT NULL DEFAULT 'WATERFALL_V1',
    ledger_journal_id BIGINT,
    is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
    reversal_allocation_id BIGINT REFERENCES repayment_allocation_events(id),
    allocated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_allocation_sum CHECK (
        allocated_charges_paise + allocated_interest_paise + allocated_principal_paise + unallocated_remainder_paise = payment_amount_paise
    )
);

-- -----------------------------------------------------------------------------
-- 3. Delinquency Records & History
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS delinquency_history (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    recalculated_date DATE NOT NULL,
    dpd INT NOT NULL CHECK (dpd >= 0),
    dpd_bucket VARCHAR(20) NOT NULL CHECK (dpd_bucket IN ('CURRENT', 'SMA_0', 'SMA_1', 'SMA_2', 'NPA_PROXY')),
    overdue_principal_paise BIGINT NOT NULL DEFAULT 0,
    overdue_interest_paise BIGINT NOT NULL DEFAULT 0,
    total_overdue_paise BIGINT NOT NULL DEFAULT 0,
    oldest_unpaid_due_date DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_loan_delinquency_date UNIQUE (loan_id, recalculated_date)
);

-- -----------------------------------------------------------------------------
-- 4. Collections Cases & Actions (Responsible Fair Practices)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS collection_cases (
    id BIGSERIAL PRIMARY KEY,
    case_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    status VARCHAR(25) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN (
            'OPEN',
            'ASSIGNED',
            'CONTACT_ATTEMPTED',
            'PROMISE_TO_PAY',
            'DISPUTED',
            'ESCALATED',
            'RESOLVED',
            'CLOSED'
        )),
    current_dpd INT NOT NULL DEFAULT 0,
    total_overdue_paise BIGINT NOT NULL DEFAULT 0,
    priority VARCHAR(15) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    assigned_officer_id VARCHAR(50),
    last_contact_at TIMESTAMP WITH TIME ZONE,
    next_followup_date DATE,
    resolution_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS collection_case_actions (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES collection_cases(id) ON DELETE RESTRICT,
    action_type VARCHAR(35) NOT NULL
        CHECK (action_type IN (
            'PHONE_CALL',
            'SMS_NOTIFICATION',
            'EMAIL_NOTICE',
            'PROMISE_TO_PAY_RECORDED',
            'DISPUTE_REGISTERED',
            'ESCALATION',
            'RESOLVED'
        )),
    contact_channel VARCHAR(30) NOT NULL DEFAULT 'SANDBOX_PHONE',
    borrower_response VARCHAR(50),
    notes TEXT NOT NULL,
    officer_id VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS promise_to_pay_records (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES collection_cases(id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    promised_amount_paise BIGINT NOT NULL CHECK (promised_amount_paise > 0),
    promised_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'HONORED', 'BROKEN', 'CANCELLED')),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 5. Loan Settlement Quotes & Closures
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loan_settlement_quotes (
    id BIGSERIAL PRIMARY KEY,
    quote_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    valid_until DATE NOT NULL,
    principal_balance_paise BIGINT NOT NULL CHECK (principal_balance_paise >= 0),
    interest_accrued_paise BIGINT NOT NULL DEFAULT 0 CHECK (interest_accrued_paise >= 0),
    prepayment_waiver_paise BIGINT NOT NULL DEFAULT 0 CHECK (prepayment_waiver_paise >= 0),
    total_settlement_paise BIGINT NOT NULL CHECK (total_settlement_paise > 0),
    is_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_quote_calc CHECK (total_settlement_paise = principal_balance_paise + interest_accrued_paise - prepayment_waiver_paise)
);

CREATE TABLE IF NOT EXISTS loan_closure_records (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    closure_type VARCHAR(25) NOT NULL
        CHECK (closure_type IN ('NORMAL_MATURITY', 'EARLY_SETTLEMENT', 'RESTRUCTURED', 'WRITE_OFF')),
    closed_by_user_id VARCHAR(50) NOT NULL,
    final_ledger_reconciled BOOLEAN NOT NULL DEFAULT TRUE,
    certificate_hash VARCHAR(64) NOT NULL,
    noc_document_json JSONB,
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 6. Servicing Multi-Way Reconciliation
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS servicing_reconciliation_batches (
    id BIGSERIAL PRIMARY KEY,
    batch_uuid VARCHAR(36) NOT NULL UNIQUE,
    reconciliation_date DATE NOT NULL,
    total_collections_verified_paise BIGINT NOT NULL DEFAULT 0,
    total_allocated_principal_paise BIGINT NOT NULL DEFAULT 0,
    total_allocated_interest_paise BIGINT NOT NULL DEFAULT 0,
    total_lender_disbursed_paise BIGINT NOT NULL DEFAULT 0,
    is_5way_balanced BOOLEAN NOT NULL DEFAULT TRUE,
    discrepancy_count INT NOT NULL DEFAULT 0,
    status VARCHAR(25) NOT NULL DEFAULT 'BALANCED'
        CHECK (status IN ('BALANCED', 'DISCREPANCY_FLAGGED', 'APPROVED_BY_OPS')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS servicing_reconciliation_exceptions (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES servicing_reconciliation_batches(id) ON DELETE RESTRICT,
    exception_type VARCHAR(30) NOT NULL
        CHECK (exception_type IN (
            'ALLOCATION_MISMATCH',
            'LEDGER_SUBLEDGER_MISMATCH',
            'DUPLICATE_PAYMENT',
            'ORPHAN_ALLOCATION',
            'FINERACT_OUTBOX_LAG'
        )),
    reference_id VARCHAR(100) NOT NULL,
    expected_amount_paise BIGINT,
    actual_amount_paise BIGINT,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- Indexes for High-Speed Servicing Operations
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_loan_servicing_status ON loan_servicing_accounts(status);
CREATE INDEX IF NOT EXISTS idx_loan_servicing_dpd ON loan_servicing_accounts(current_dpd, dpd_bucket);
CREATE INDEX IF NOT EXISTS idx_loan_servicing_due_date ON loan_servicing_accounts(next_installment_due_date);
CREATE INDEX IF NOT EXISTS idx_repayment_allocations_loan ON repayment_allocation_events(loan_id);
CREATE INDEX IF NOT EXISTS idx_delinquency_history_loan ON delinquency_history(loan_id, recalculated_date);
CREATE INDEX IF NOT EXISTS idx_collection_cases_status ON collection_cases(status, priority);
CREATE INDEX IF NOT EXISTS idx_collection_case_actions_case ON collection_case_actions(case_id);
CREATE INDEX IF NOT EXISTS idx_ptp_case ON promise_to_pay_records(case_id, status);
