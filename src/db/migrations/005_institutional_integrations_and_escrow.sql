-- =============================================================================
-- Migration 005: Institutional Integrations, Escrow, eSign, Mandates & Collections
-- Engine: PostgreSQL 16 / WebAssembly PGlite
-- Conforms to: RBI NBFC-P2P Directions, Digital Lending Guidelines & Fail-Closed Gates
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Trustee Escrow Provider Accounts & Transfers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS escrow_provider_accounts (
    id BIGSERIAL PRIMARY KEY,
    account_uuid VARCHAR(36) NOT NULL UNIQUE,
    account_number VARCHAR(34) NOT NULL UNIQUE,
    ifsc_code VARCHAR(11) NOT NULL,
    trustee_name VARCHAR(100) NOT NULL DEFAULT 'ICICI Trusteeship Services Limited',
    bank_name VARCHAR(50) NOT NULL DEFAULT 'ICICI Bank Limited',
    account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('DISBURSEMENT', 'COLLECTION')),
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    reported_balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (reported_balance_paise >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS escrow_transfer_requests (
    id BIGSERIAL PRIMARY KEY,
    request_uuid VARCHAR(36) NOT NULL UNIQUE,
    transfer_type VARCHAR(30) NOT NULL CHECK (transfer_type IN ('DISBURSEMENT_TO_BORROWER', 'LENDER_CAPITAL_REFUND', 'INTER_ESCROW_SETTLEMENT', 'FEE_SWEEP')),
    source_escrow_account_id BIGINT NOT NULL REFERENCES escrow_provider_accounts(id) ON DELETE RESTRICT,
    beneficiary_name VARCHAR(150) NOT NULL,
    beneficiary_account VARCHAR(34) NOT NULL,
    beneficiary_ifsc VARCHAR(11) NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'CREATED'
        CHECK (status IN ('CREATED', 'PENDING', 'SUBMITTED', 'PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED', 'EXPIRED', 'UNKNOWN')),
    utr_number VARCHAR(64),
    provider_reference VARCHAR(100),
    failure_reason TEXT,
    idempotency_key VARCHAR(100) NOT NULL UNIQUE,
    environment VARCHAR(20) NOT NULL DEFAULT 'sandbox',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS escrow_statement_lines (
    id BIGSERIAL PRIMARY KEY,
    escrow_account_id BIGINT NOT NULL REFERENCES escrow_provider_accounts(id) ON DELETE RESTRICT,
    statement_date DATE NOT NULL,
    transaction_date TIMESTAMP WITH TIME ZONE NOT NULL,
    value_date DATE NOT NULL,
    narration TEXT NOT NULL,
    ref_number VARCHAR(64) NOT NULL,
    debit_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
    credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
    balance_paise BIGINT NOT NULL CHECK (balance_paise >= 0),
    is_reconciled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_debit_or_credit CHECK (debit_paise > 0 OR credit_paise > 0)
);

CREATE TABLE IF NOT EXISTS escrow_reconciliation_batches (
    id BIGSERIAL PRIMARY KEY,
    batch_uuid VARCHAR(36) NOT NULL UNIQUE,
    reconciliation_date DATE NOT NULL,
    total_bank_credits_paise BIGINT NOT NULL DEFAULT 0,
    total_bank_debits_paise BIGINT NOT NULL DEFAULT 0,
    total_app_credits_paise BIGINT NOT NULL DEFAULT 0,
    total_app_debits_paise BIGINT NOT NULL DEFAULT 0,
    matched_count INT NOT NULL DEFAULT 0,
    unmatched_count INT NOT NULL DEFAULT 0,
    status VARCHAR(25) NOT NULL DEFAULT 'MATCHED'
        CHECK (status IN ('MATCHED', 'DISCREPANCY_FLAGGED', 'APPROVED_BY_OPS')),
    reconciled_by VARCHAR(50) NOT NULL DEFAULT 'SYSTEM_RECON_ENGINE',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
    id BIGSERIAL PRIMARY KEY,
    batch_id BIGINT NOT NULL REFERENCES escrow_reconciliation_batches(id) ON DELETE RESTRICT,
    exception_type VARCHAR(30) NOT NULL CHECK (exception_type IN ('MISSING_IN_BANK', 'MISSING_IN_APP', 'AMOUNT_MISMATCH', 'TIMING_LAG', 'UNEXPECTED_BALANCE')),
    reference_id VARCHAR(100) NOT NULL,
    expected_amount_paise BIGINT,
    actual_amount_paise BIGINT,
    discrepancy_amount_paise BIGINT NOT NULL DEFAULT 0,
    investigation_notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'WRITTEN_OFF')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 2. Digital Loan Agreements & eSign
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loan_agreement_templates (
    id VARCHAR(50) PRIMARY KEY,
    template_code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    version INT NOT NULL DEFAULT 1,
    template_body TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS loan_agreements (
    id BIGSERIAL PRIMARY KEY,
    agreement_uuid VARCHAR(36) NOT NULL UNIQUE,
    loan_id BIGINT NOT NULL UNIQUE REFERENCES loans(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    template_id VARCHAR(50) NOT NULL REFERENCES loan_agreement_templates(id),
    document_version INT NOT NULL DEFAULT 1,
    status VARCHAR(25) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'GENERATED', 'PENDING_REVIEW', 'APPROVED', 'SENT_FOR_SIGNATURE', 'PARTIALLY_SIGNED', 'FULLY_SIGNED', 'REJECTED', 'EXPIRED', 'CANCELLED')),
    document_hash VARCHAR(64) NOT NULL,
    contract_data_json TEXT NOT NULL,
    signing_provider VARCHAR(50) NOT NULL DEFAULT 'SANDBOX_NESL',
    provider_request_id VARCHAR(100),
    signed_document_hash VARCHAR(64),
    signed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS esign_provider_events (
    id BIGSERIAL PRIMARY KEY,
    event_uuid VARCHAR(36) NOT NULL UNIQUE,
    agreement_id BIGINT NOT NULL REFERENCES loan_agreements(id) ON DELETE RESTRICT,
    event_type VARCHAR(50) NOT NULL,
    provider_reference VARCHAR(100) NOT NULL,
    payload_json TEXT NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 3. Repayment Collections & Mandates
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS collection_mandates (
    id BIGSERIAL PRIMARY KEY,
    mandate_uuid VARCHAR(36) NOT NULL UNIQUE,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    mandate_type VARCHAR(20) NOT NULL CHECK (mandate_type IN ('ENACH', 'NACH_PHYSICAL', 'UPI_AUTOPAY')),
    bank_account_number VARCHAR(34) NOT NULL,
    bank_ifsc VARCHAR(11) NOT NULL,
    max_amount_paise BIGINT NOT NULL CHECK (max_amount_paise > 0),
    frequency VARCHAR(20) NOT NULL DEFAULT 'MONTHLY',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'PENDING_VERIFICATION', 'SUBMITTED', 'ACTIVE', 'PAUSED', 'REVOKED', 'EXPIRED', 'FAILED')),
    provider_mandate_id VARCHAR(100),
    umrn VARCHAR(50), -- Unique Mandate Reference Number (NPCI)
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- (repayment_schedules table is managed by migration 003)

CREATE TABLE IF NOT EXISTS collection_requests (
    id BIGSERIAL PRIMARY KEY,
    request_uuid VARCHAR(36) NOT NULL UNIQUE,
    mandate_id BIGINT NOT NULL REFERENCES collection_mandates(id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    schedule_id BIGINT NOT NULL REFERENCES repayment_schedules(id) ON DELETE RESTRICT,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    attempt_number INT NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'INITIATED'
        CHECK (status IN ('INITIATED', 'SUBMITTED', 'PROCESSING', 'SUCCESS', 'FAILED', 'REVERSED')),
    provider_transaction_id VARCHAR(100),
    gateway_name VARCHAR(50) NOT NULL DEFAULT 'SANDBOX_PAYMENT_GATEWAY',
    error_code VARCHAR(50),
    error_message TEXT,
    executed_at TIMESTAMP WITH TIME ZONE,
    settled_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_webhooks (
    id BIGSERIAL PRIMARY KEY,
    webhook_uuid VARCHAR(36) NOT NULL UNIQUE,
    gateway_name VARCHAR(50) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    signature VARCHAR(128) NOT NULL,
    payload_json TEXT NOT NULL,
    status VARCHAR(25) NOT NULL DEFAULT 'RECEIVED'
        CHECK (status IN ('RECEIVED', 'VERIFIED', 'PROCESSED', 'FAILED', 'IGNORED_DUPLICATE')),
    received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- 4. Apache Fineract Synchronization
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fineract_sync_events (
    id BIGSERIAL PRIMARY KEY,
    event_uuid VARCHAR(36) NOT NULL UNIQUE,
    outbox_id BIGINT,
    entity_type VARCHAR(30) NOT NULL CHECK (entity_type IN ('CLIENT', 'LOAN_ACCOUNT', 'JOURNAL_ENTRY', 'DISBURSEMENT', 'REPAYMENT')),
    entity_id VARCHAR(50) NOT NULL,
    fineract_resource_id BIGINT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'SYNCED', 'FAILED', 'DEAD_LETTER')),
    retry_count INT NOT NULL DEFAULT 0,
    last_error TEXT,
    synced_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fineract_gl_mappings (
    id SERIAL PRIMARY KEY,
    app_account_code VARCHAR(50) NOT NULL UNIQUE,
    fineract_gl_code VARCHAR(50) NOT NULL UNIQUE,
    fineract_gl_id INT,
    account_name VARCHAR(100) NOT NULL,
    account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))
);

-- -----------------------------------------------------------------------------
-- 5. Seed Sandbox Dual Escrow Accounts, Standard Templates & GL Mappings
-- -----------------------------------------------------------------------------
INSERT INTO escrow_provider_accounts (
    id, account_uuid, account_number, ifsc_code, trustee_name, bank_name, account_type, reported_balance_paise, is_active
) VALUES 
(1, 'ESC_DISB_01', '999000111222', 'ICIC0000011', 'ICICI Trusteeship Services Limited', 'ICICI Bank Limited', 'DISBURSEMENT', 5000000000, true),
(2, 'ESC_COLL_01', '999000333444', 'ICIC0000011', 'ICICI Trusteeship Services Limited', 'ICICI Bank Limited', 'COLLECTION', 5000000000, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO loan_agreement_templates (id, template_code, name, version, template_body, is_active)
VALUES ('AGR_TPL_P2P_2025_V1', 'P2P_LOAN_V1', 'Master Peer-to-Peer Loan Agreement', 1, 'Standard IT Act 2000 Section 10A Master P2P Agreement Body', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO fineract_gl_mappings (app_account_code, fineract_gl_code, fineract_gl_id, account_name, account_type)
VALUES 
('1001', '1001-ESC-DISB', 1, 'Bank Asset: Escrow 1 (Lender Pool)', 'ASSET'),
('1002', '1002-ESC-COLL', 2, 'Bank Asset: Escrow 2 (Borrower Pool)', 'ASSET'),
('1010', '1010-LOANS-OUT', 3, 'Loan Principal Outstanding (Receivable)', 'ASSET'),
('2001', '2001-LENDER-CAP', 4, 'Lender Payable: Unallocated Escrow 1', 'LIABILITY'),
('2002', '2002-BORR-DISB', 5, 'Borrower Disbursement Payable', 'LIABILITY'),
('4001', '4001-FEE-INC', 6, 'Platform Facilitation Fee Income', 'INCOME')
ON CONFLICT (app_account_code) DO NOTHING;
