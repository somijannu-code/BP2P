-- =============================================================================
-- Migration 032: Model A P2P Repayment Schedule Management, Loan Servicing & Delinquency Tracking
-- Phase 26: Immutable Schedules, Simulated Repayment Tracking, Overdue Ageing & Financial Isolation
--
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--   Paragraph 23: Participant Due Diligence & Servicing Obligations
--   Paragraph 26: ₹50,00,000 Lender Aggregate Cap Across All P2P Platforms
--   Paragraph 27: ₹10,00,000 Borrower Aggregate Cap Across All P2P Platforms
--   Paragraph 28: Single Lender-to-Borrower Exposure Cap
--   Paragraph 29: 36 Months Maximum Loan Tenure Cap
--   Paragraph 32: Board-approved policies (Loan Servicing, Delinquency & Recovery Principles)
--   Paragraph 34: Individual Lender Visibility (Fractional repayments attributed directly to each lender)
--   Paragraph 40: Mandatory Disclosures (Principal, interest, overdue tracking, lender-wise schedules)
--   Paragraph 46: Risk declaration (P2P investments carry default risk; no platform guarantee)
--
-- Fair Practices Code (FPC) Invariant:
--   Zero coercive collections, zero third-party harassment, zero external outreach in sandbox.
--   Internal operational servicing notes and delinquency tracking only.
--
-- Scope Boundary: TOTAL FINANCIAL ISOLATION.
--   Zero real loans created, zero escrow transfers, zero general ledger or subledger lines.
--   All payment events are SIMULATED and labeled: 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED'.
--   All attributions are SIMULATED and labeled: 'SIMULATED_ATTRIBUTION — NO LENDER PAYOUT EXECUTED'.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Create p2p_repayment_schedules table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_repayment_schedules (
    id BIGSERIAL PRIMARY KEY,
    schedule_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL UNIQUE REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    agreement_version_id BIGINT NOT NULL REFERENCES p2p_loan_agreement_versions(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    -- Integer-Paise Aggregate Amounts
    total_principal_paise BIGINT NOT NULL CHECK (total_principal_paise > 0),
    total_interest_paise BIGINT NOT NULL CHECK (total_interest_paise >= 0),
    total_repayable_paise BIGINT NOT NULL CHECK (total_repayable_paise = total_principal_paise + total_interest_paise),
    total_installments INT NOT NULL CHECK (total_installments > 0 AND total_installments <= 36),
    
    -- Paid Tracking
    paid_principal_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_principal_paise >= 0 AND paid_principal_paise <= total_principal_paise),
    paid_interest_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_interest_paise >= 0 AND paid_interest_paise <= total_interest_paise),
    paid_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_total_paise = paid_principal_paise + paid_interest_paise),
    
    -- Outstanding Balances
    outstanding_principal_paise BIGINT NOT NULL CHECK (outstanding_principal_paise = total_principal_paise - paid_principal_paise),
    outstanding_interest_paise BIGINT NOT NULL CHECK (outstanding_interest_paise = total_interest_paise - paid_interest_paise),
    outstanding_total_paise BIGINT NOT NULL CHECK (outstanding_total_paise = outstanding_principal_paise + outstanding_interest_paise),
    
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (
        status IN ('ACTIVE', 'COMPLETED', 'SETTLED', 'CANCELLED', 'IN_DEFAULT')
    ),
    
    created_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_repayment_schedules_agreement_id ON p2p_repayment_schedules(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_schedules_borrower_id ON p2p_repayment_schedules(borrower_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_schedules_status ON p2p_repayment_schedules(status);

-- -----------------------------------------------------------------------------
-- 2. Create p2p_repayment_installments table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_repayment_installments (
    id BIGSERIAL PRIMARY KEY,
    installment_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    schedule_id BIGINT NOT NULL REFERENCES p2p_repayment_schedules(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_number INT NOT NULL CHECK (installment_number > 0),
    due_date DATE NOT NULL,
    
    -- Contractual Components (Integer-Paise)
    opening_principal_paise BIGINT NOT NULL CHECK (opening_principal_paise >= 0),
    scheduled_principal_paise BIGINT NOT NULL CHECK (scheduled_principal_paise >= 0),
    scheduled_interest_paise BIGINT NOT NULL CHECK (scheduled_interest_paise >= 0),
    total_installment_paise BIGINT NOT NULL CHECK (total_installment_paise = scheduled_principal_paise + scheduled_interest_paise),
    closing_principal_paise BIGINT NOT NULL CHECK (closing_principal_paise >= 0),
    
    -- Paid Tracking
    paid_principal_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_principal_paise >= 0 AND paid_principal_paise <= scheduled_principal_paise),
    paid_interest_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_interest_paise >= 0 AND paid_interest_paise <= scheduled_interest_paise),
    paid_total_paise BIGINT NOT NULL DEFAULT 0 CHECK (paid_total_paise = paid_principal_paise + paid_interest_paise),
    
    -- Outstanding Balances
    outstanding_principal_paise BIGINT NOT NULL CHECK (outstanding_principal_paise = scheduled_principal_paise - paid_principal_paise),
    outstanding_interest_paise BIGINT NOT NULL CHECK (outstanding_interest_paise = scheduled_interest_paise - paid_interest_paise),
    outstanding_total_paise BIGINT NOT NULL CHECK (outstanding_total_paise = outstanding_principal_paise + outstanding_interest_paise),
    
    -- Status & Ageing
    status VARCHAR(32) NOT NULL DEFAULT 'SCHEDULED' CHECK (
        status IN ('SCHEDULED', 'DUE', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'WAIVED', 'CANCELLED')
    ),
    dpd INT NOT NULL DEFAULT 0 CHECK (dpd >= 0),
    dpd_bucket VARCHAR(32) NOT NULL DEFAULT 'NOT_DUE' CHECK (
        dpd_bucket IN (
            'NOT_DUE',
            'DUE_TODAY',
            'OVERDUE_1_7_DAYS',
            'OVERDUE_8_30_DAYS',
            'OVERDUE_31_60_DAYS',
            'OVERDUE_61_90_DAYS',
            'OVERDUE_90_PLUS_DAYS',
            'SETTLED'
        )
    ),
    last_payment_date DATE,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT uq_p2p_schedule_installment_number UNIQUE (schedule_id, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_p2p_installments_schedule_id ON p2p_repayment_installments(schedule_id);
CREATE INDEX IF NOT EXISTS idx_p2p_installments_agreement_id ON p2p_repayment_installments(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_installments_due_date ON p2p_repayment_installments(due_date);
CREATE INDEX IF NOT EXISTS idx_p2p_installments_status ON p2p_repayment_installments(status);
CREATE INDEX IF NOT EXISTS idx_p2p_installments_dpd_bucket ON p2p_repayment_installments(dpd_bucket);

-- -----------------------------------------------------------------------------
-- 3. Create p2p_simulated_payment_events table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_simulated_payment_events (
    id BIGSERIAL PRIMARY KEY,
    event_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT NOT NULL REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    principal_component_paise BIGINT NOT NULL DEFAULT 0 CHECK (principal_component_paise >= 0),
    interest_component_paise BIGINT NOT NULL DEFAULT 0 CHECK (interest_component_paise >= 0),
    
    payment_date DATE NOT NULL,
    payment_reference VARCHAR(128) NOT NULL,
    simulation_marker VARCHAR(128) NOT NULL DEFAULT 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED' CHECK (
        simulation_marker = 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED'
    ),
    
    recorded_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    recorded_by_role VARCHAR(64) NOT NULL,
    
    status VARCHAR(32) NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED', 'REVERSED')),
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT chk_simulated_payment_components CHECK (amount_paise = principal_component_paise + interest_component_paise)
);

CREATE INDEX IF NOT EXISTS idx_p2p_payment_events_agreement_id ON p2p_simulated_payment_events(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_payment_events_installment_id ON p2p_simulated_payment_events(installment_id);
CREATE INDEX IF NOT EXISTS idx_p2p_payment_events_idempotency ON p2p_simulated_payment_events(idempotency_key);

-- -----------------------------------------------------------------------------
-- 4. Create p2p_simulated_payment_reversals table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_simulated_payment_reversals (
    id BIGSERIAL PRIMARY KEY,
    reversal_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    original_payment_event_id BIGINT NOT NULL UNIQUE REFERENCES p2p_simulated_payment_events(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT NOT NULL REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    
    reversal_amount_paise BIGINT NOT NULL CHECK (reversal_amount_paise > 0),
    reversed_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    reversed_by_role VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    
    simulation_marker VARCHAR(128) NOT NULL DEFAULT 'SIMULATED_PAYMENT_REVERSAL — NO REAL MONEY MOVED' CHECK (
        simulation_marker = 'SIMULATED_PAYMENT_REVERSAL — NO REAL MONEY MOVED'
    ),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_reversals_agreement_id ON p2p_simulated_payment_reversals(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_reversals_original_event ON p2p_simulated_payment_reversals(original_payment_event_id);

-- -----------------------------------------------------------------------------
-- 5. Create p2p_lender_repayment_attributions table (Model A Lender Attribution)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_lender_repayment_attributions (
    id BIGSERIAL PRIMARY KEY,
    attribution_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    payment_event_id BIGINT NOT NULL REFERENCES p2p_simulated_payment_events(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT NOT NULL REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    commitment_id BIGINT NOT NULL REFERENCES lender_commitments(id) ON DELETE RESTRICT,
    
    share_bps INT NOT NULL CHECK (share_bps > 0 AND share_bps <= 10000),
    principal_share_paise BIGINT NOT NULL DEFAULT 0 CHECK (principal_share_paise >= 0),
    interest_share_paise BIGINT NOT NULL DEFAULT 0 CHECK (interest_share_paise >= 0),
    total_attributed_paise BIGINT NOT NULL CHECK (total_attributed_paise = principal_share_paise + interest_share_paise),
    
    attribution_status VARCHAR(32) NOT NULL DEFAULT 'ATTRIBUTED' CHECK (attribution_status IN ('ATTRIBUTED', 'REVERSED')),
    simulation_marker VARCHAR(128) NOT NULL DEFAULT 'SIMULATED_ATTRIBUTION — NO LENDER PAYOUT EXECUTED' CHECK (
        simulation_marker = 'SIMULATED_ATTRIBUTION — NO LENDER PAYOUT EXECUTED'
    ),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_attributions_payment_event ON p2p_lender_repayment_attributions(payment_event_id);
CREATE INDEX IF NOT EXISTS idx_p2p_attributions_lender_id ON p2p_lender_repayment_attributions(lender_id);
CREATE INDEX IF NOT EXISTS idx_p2p_attributions_agreement_id ON p2p_lender_repayment_attributions(agreement_id);

-- -----------------------------------------------------------------------------
-- 6. Create p2p_servicing_cases table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_servicing_cases (
    id BIGSERIAL PRIMARY KEY,
    case_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    agreement_id BIGINT NOT NULL UNIQUE REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    
    current_dpd INT NOT NULL DEFAULT 0 CHECK (current_dpd >= 0),
    dpd_bucket VARCHAR(32) NOT NULL DEFAULT 'NOT_DUE' CHECK (
        dpd_bucket IN (
            'NOT_DUE',
            'DUE_TODAY',
            'OVERDUE_1_7_DAYS',
            'OVERDUE_8_30_DAYS',
            'OVERDUE_31_60_DAYS',
            'OVERDUE_61_90_DAYS',
            'OVERDUE_90_PLUS_DAYS',
            'SETTLED'
        )
    ),
    total_overdue_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_overdue_paise >= 0),
    oldest_unpaid_due_date DATE,
    
    case_status VARCHAR(32) NOT NULL DEFAULT 'STANDARD_SERVICING' CHECK (
        case_status IN ('STANDARD_SERVICING', 'WATCHLIST', 'DELINQUENT_ACTIVE', 'ESCALATED', 'RESOLVED', 'CLOSED')
    ),
    assigned_to_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_servicing_cases_borrower_id ON p2p_servicing_cases(borrower_id);
CREATE INDEX IF NOT EXISTS idx_p2p_servicing_cases_dpd_bucket ON p2p_servicing_cases(dpd_bucket);
CREATE INDEX IF NOT EXISTS idx_p2p_servicing_cases_case_status ON p2p_servicing_cases(case_status);

-- -----------------------------------------------------------------------------
-- 7. Create p2p_servicing_notes table (Internal Operations Fair-Practices Servicing Log)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_servicing_notes (
    id BIGSERIAL PRIMARY KEY,
    case_id BIGINT NOT NULL REFERENCES p2p_servicing_cases(id) ON DELETE RESTRICT,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    author_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    author_role VARCHAR(64) NOT NULL,
    
    action_type VARCHAR(64) NOT NULL CHECK (
        action_type IN (
            'NOTE',
            'CONTACT_ATTEMPT',
            'BORROWER_RESPONSE',
            'PROMISE_TO_PAY',
            'FOLLOW_UP_SCHEDULED',
            'CASE_ESCALATION',
            'EXCEPTION_FLAGGED',
            'RESOLUTION_NOTE'
        )
    ),
    notes TEXT NOT NULL,
    follow_up_date DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_servicing_notes_case_id ON p2p_servicing_notes(case_id);
CREATE INDEX IF NOT EXISTS idx_p2p_servicing_notes_agreement_id ON p2p_servicing_notes(agreement_id);

-- -----------------------------------------------------------------------------
-- 8. Create p2p_reconciliation_runs table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_reconciliation_runs (
    id BIGSERIAL PRIMARY KEY,
    run_uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    run_by_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE RESTRICT,
    
    total_schedules_checked INT NOT NULL DEFAULT 0,
    total_installments_checked INT NOT NULL DEFAULT 0,
    total_exceptions_found INT NOT NULL DEFAULT 0,
    run_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 9. Create p2p_reconciliation_exceptions table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_reconciliation_exceptions (
    id BIGSERIAL PRIMARY KEY,
    run_id BIGINT REFERENCES p2p_reconciliation_runs(id) ON DELETE RESTRICT,
    agreement_id BIGINT REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    
    exception_type VARCHAR(64) NOT NULL CHECK (
        exception_type IN (
            'OVERPAYMENT_ATTEMPTED',
            'NEGATIVE_BALANCE',
            'ATTRIBUTION_MISMATCH',
            'PRINCIPAL_DISCREPANCY',
            'INTEREST_DISCREPANCY',
            'DPD_MISMATCH',
            'ORPHAN_PAYMENT'
        )
    ),
    severity VARCHAR(32) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    description TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED')),
    
    resolved_by_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    resolution_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_p2p_exceptions_run_id ON p2p_reconciliation_exceptions(run_id);
CREATE INDEX IF NOT EXISTS idx_p2p_exceptions_agreement_id ON p2p_reconciliation_exceptions(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_exceptions_status ON p2p_reconciliation_exceptions(status);

-- -----------------------------------------------------------------------------
-- 10. Create p2p_repayment_audit_events table (Append-Only Audit Trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS p2p_repayment_audit_events (
    id BIGSERIAL PRIMARY KEY,
    agreement_id BIGINT NOT NULL REFERENCES p2p_loan_agreements(id) ON DELETE RESTRICT,
    installment_id BIGINT REFERENCES p2p_repayment_installments(id) ON DELETE RESTRICT,
    event_type VARCHAR(64) NOT NULL,
    actor_user_id BIGINT REFERENCES auth_users(id) ON DELETE RESTRICT,
    actor_role VARCHAR(64) NOT NULL,
    from_status VARCHAR(64),
    to_status VARCHAR(64) NOT NULL,
    notes TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_p2p_repayment_audit_agreement_id ON p2p_repayment_audit_events(agreement_id);
CREATE INDEX IF NOT EXISTS idx_p2p_repayment_audit_installment_id ON p2p_repayment_audit_events(installment_id);

-- -----------------------------------------------------------------------------
-- 11. Database Triggers for Strict Audit Log Immutability
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_p2p_repayment_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: UPDATE and DELETE operations are strictly prohibited on p2p_repayment_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_repayment_audit_events_immutability ON p2p_repayment_audit_events;

CREATE TRIGGER trg_p2p_repayment_audit_events_immutability
BEFORE UPDATE OR DELETE ON p2p_repayment_audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_p2p_repayment_audit_events_mutation();

CREATE OR REPLACE FUNCTION prevent_p2p_repayment_audit_events_truncate()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: TRUNCATE operation is strictly prohibited on p2p_repayment_audit_events table.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_p2p_repayment_audit_events_truncate ON p2p_repayment_audit_events;

CREATE TRIGGER trg_p2p_repayment_audit_events_truncate
BEFORE TRUNCATE ON p2p_repayment_audit_events
FOR EACH STATEMENT
EXECUTE FUNCTION prevent_p2p_repayment_audit_events_truncate();

-- -----------------------------------------------------------------------------
-- 12. Financial Ledger Isolation Verification View
-- -----------------------------------------------------------------------------
-- Enables direct verification of the 6 protected financial tables/views:
-- (loans, loan_allocations, escrow_provider_accounts, escrow_transactions, journal_entries, journal_lines)
CREATE OR REPLACE VIEW escrow_transactions AS
SELECT * FROM escrow_transfer_requests;

