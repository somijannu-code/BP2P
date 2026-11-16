-- =============================================================================
-- Migration 002: Immutable Double-Entry Financial Ledger & Escrow Orchestration
-- Domain: Financial Accounting, Chart of Accounts, Journal Entries, Bank Escrow
-- Currency Standard: All monetary amounts in BIGINT integer PAISE (1 INR = 100 Paise)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Domain H: Bank-Promoted Trustee Escrow Orchestration
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS escrow_accounts (
    id VARCHAR(50) PRIMARY KEY, -- e.g. "ESCROW_1_LENDER_POOL", "ESCROW_2_BORROWER_POOL"
    account_number_masked VARCHAR(30) NOT NULL,
    bank_name VARCHAR(100) NOT NULL,
    trustee_name VARCHAR(100) NOT NULL,
    pool_type VARCHAR(30) NOT NULL CHECK (pool_type IN ('LENDER_INFLOW_DISBURSEMENT', 'BORROWER_COLLECTION_DISTRIBUTION')),
    current_reconciled_balance_paise BIGINT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS escrow_instructions (
    id VARCHAR(64) PRIMARY KEY, -- Client Reference ID (UUIDv4)
    idempotency_key VARCHAR(64) NOT NULL UNIQUE,
    escrow_account_id VARCHAR(50) NOT NULL REFERENCES escrow_accounts(id),
    instruction_type VARCHAR(30) NOT NULL CHECK (instruction_type IN ('DISBURSEMENT', 'LENDER_DISTRIBUTION', 'ESCROW_AGING_REFUND', 'FEE_TRANSFER')),
    target_bank_account_id BIGINT REFERENCES bank_accounts(id),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'INITIATED' 
        CHECK (status IN ('INITIATED', 'SENT_TO_TRUSTEE', 'CONFIRMED_SETTLED', 'FAILED', 'REVERSED')),
    bank_utr VARCHAR(64),
    failure_reason VARCHAR(255),
    initiated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at TIMESTAMP WITH TIME ZONE
);

-- -----------------------------------------------------------------------------
-- Domain I: Double-Entry General Ledger (Fineract Mirror / Operational Ledger)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ledger_accounts (
    account_code VARCHAR(20) PRIMARY KEY, -- e.g. '1001', '1002', '2001', '4001'
    account_name VARCHAR(100) NOT NULL,
    account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
    parent_account_code VARCHAR(20) REFERENCES ledger_accounts(account_code),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS journal_entries (
    id BIGSERIAL PRIMARY KEY,
    transaction_uuid VARCHAR(64) NOT NULL UNIQUE, -- UUIDv4 transaction identifier
    idempotency_key VARCHAR(64) NOT NULL UNIQUE,
    source_event_type VARCHAR(50) NOT NULL,       -- e.g. 'LENDER_DEPOSIT', 'LOAN_DISBURSEMENT', 'REPAYMENT_REALIZED'
    source_event_ref VARCHAR(64) NOT NULL,        -- Reference to loan_id, repayment_id, etc.
    entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
    description VARCHAR(255) NOT NULL,
    total_amount_paise BIGINT NOT NULL CHECK (total_amount_paise > 0),
    posted_by_user_id BIGINT,
    fineract_transaction_id BIGINT,
    is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
    reversal_entry_id BIGINT REFERENCES journal_entries(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS journal_lines (
    id BIGSERIAL PRIMARY KEY,
    entry_id BIGINT NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
    account_code VARCHAR(20) NOT NULL REFERENCES ledger_accounts(account_code) ON DELETE RESTRICT,
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    participant_id BIGINT REFERENCES participants(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reconciliation_reports (
    id BIGSERIAL PRIMARY KEY,
    reconciliation_date DATE NOT NULL UNIQUE,
    escrow_1_bank_balance_paise BIGINT NOT NULL,
    escrow_1_gateway_balance_paise BIGINT NOT NULL,
    escrow_1_gl_balance_paise BIGINT NOT NULL,
    escrow_1_variance_paise BIGINT NOT NULL,
    escrow_2_bank_balance_paise BIGINT NOT NULL,
    escrow_2_gateway_balance_paise BIGINT NOT NULL,
    escrow_2_gl_balance_paise BIGINT NOT NULL,
    escrow_2_variance_paise BIGINT NOT NULL,
    status VARCHAR(30) NOT NULL CHECK (status IN ('RECONCILED_BALANCED', 'VARIANCE_DETECTED', 'INVESTIGATION_RESOLVED')),
    reconciled_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notes TEXT
);

-- Seed Core P2P Chart of Accounts
INSERT INTO ledger_accounts (account_code, account_name, account_type, description) VALUES
('1001', 'Bank Asset: Escrow 1 (Lender Pool)', 'ASSET', 'Trustee Escrow 1 holding unallocated lender deposits'),
('1002', 'Bank Asset: Escrow 2 (Borrower Pool)', 'ASSET', 'Trustee Escrow 2 holding realized EMI collections'),
('1003', 'Bank Asset: Platform Operational Account', 'ASSET', 'Platform corporate operating account for fees'),
('1010', 'Loan Principal Outstanding (Receivable)', 'ASSET', 'Total active reducing principal outstanding'),
('2001', 'Lender Payable: Unallocated Escrow 1', 'LIABILITY', 'Claims of lenders on unallocated Escrow 1 float'),
('2002', 'Borrower Disbursement Payable', 'LIABILITY', 'Approved loan funds cleared for bank transfer to borrower'),
('2010', 'Lender Payable: Realized EMI Collections', 'LIABILITY', 'Realized EMI funds held in Escrow 2 pending lender distribution'),
('4001', 'Platform Facilitation Fee Income', 'REVENUE', 'Earned fee income on loan facilitation'),
('4002', 'Late Payment Penal Charges Income', 'REVENUE', 'Administrative late fees collected from delinquent borrowers'),
('5001', 'Bank Trustee Service Expense', 'EXPENSE', 'Direct fees paid to Bank Trustee company for escrow management')
ON CONFLICT (account_code) DO NOTHING;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(entry_date);
CREATE INDEX IF NOT EXISTS idx_journal_entries_event ON journal_entries(source_event_type, source_event_ref);
CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_code);
CREATE INDEX IF NOT EXISTS idx_escrow_instructions_status ON escrow_instructions(status);
