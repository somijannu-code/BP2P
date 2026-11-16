-- =============================================================================
-- Migration 001: Core P2P Platform Schema
-- Domains: Identity, KYC, Credit Risk, Loan Origination, Marketplace & Matching
-- Fulfills: RBI NBFC-P2P Directions, 2025 (Nov 28, 2025)
-- Currency Standard: All monetary amounts in BIGINT integer PAISE (1 INR = 100 Paise)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Domain A: Identity & Access Management
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS participants (
    id BIGSERIAL PRIMARY KEY,
    participant_type VARCHAR(20) NOT NULL CHECK (participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER', 'BORROWER', 'EMPLOYEE')),
    mobile_number VARCHAR(15) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL UNIQUE,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING_VERIFICATION' 
        CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'DEACTIVATED')),
    registered_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS identity_records (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    pan_blind_index VARCHAR(64) NOT NULL UNIQUE, -- HMAC-SHA256(pan, salt) for exact match
    pan_masked VARCHAR(10) NOT NULL,            -- "ABCDE****F"
    pan_encrypted BYTEA NOT NULL,                -- AES-256-GCM ciphertext
    aadhaar_masked VARCHAR(14) NOT NULL,         -- "XXXX-XXXX-1234" (UIDAI Sec 29 compliance)
    aadhaar_xml_hash VARCHAR(64) NOT NULL,       -- SHA-256 of Digilocker XML
    uidai_ref_token VARCHAR(255) NOT NULL,       -- Digilocker / UIDAI verification token
    full_legal_name VARCHAR(255) NOT NULL,
    date_of_birth DATE NOT NULL,
    verified_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bank_accounts (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    account_number_masked VARCHAR(30) NOT NULL,
    account_number_encrypted BYTEA NOT NULL,
    ifsc_code VARCHAR(11) NOT NULL,
    bank_name VARCHAR(100) NOT NULL,
    account_holder_name VARCHAR(255) NOT NULL,
    is_penny_drop_verified BOOLEAN NOT NULL DEFAULT FALSE,
    penny_drop_utr VARCHAR(64),
    verification_match_score INT CHECK (verification_match_score BETWEEN 0 AND 100),
    is_primary_escrow_return_account BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lender_profiles (
    participant_id BIGINT PRIMARY KEY REFERENCES participants(id) ON DELETE RESTRICT,
    declared_outside_p2p_exposure_paise BIGINT NOT NULL DEFAULT 0 CHECK (declared_outside_p2p_exposure_paise >= 0),
    active_platform_investments_paise BIGINT NOT NULL DEFAULT 0 CHECK (active_platform_investments_paise >= 0),
    unallocated_escrow_float_paise BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_escrow_float_paise >= 0),
    -- Statutory: Total exposure across all platforms must not exceed ₹50,00,000 (500,000,000 paise)
    CONSTRAINT chk_lender_aggregate_statutory_limit CHECK (
        (active_platform_investments_paise + unallocated_escrow_float_paise + declared_outside_p2p_exposure_paise) <= 500000000
    ),
    has_valid_ca_net_worth_cert BOOLEAN NOT NULL DEFAULT FALSE,
    ca_cert_document_id VARCHAR(255),
    ca_cert_verified_at TIMESTAMP WITH TIME ZONE,
    nominee_name VARCHAR(255),
    nominee_relationship VARCHAR(50),
    nominee_contact VARCHAR(15),
    risk_tolerance_profile VARCHAR(30) DEFAULT 'MODERATE',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS borrower_profiles (
    participant_id BIGINT PRIMARY KEY REFERENCES participants(id) ON DELETE RESTRICT,
    employment_type VARCHAR(30) NOT NULL CHECK (employment_type IN ('SALARIED', 'SELF_EMPLOYED_PROFESSIONAL', 'BUSINESS_OWNER')),
    employer_name VARCHAR(255),
    verified_monthly_income_paise BIGINT NOT NULL CHECK (verified_monthly_income_paise > 0),
    residential_status VARCHAR(30) NOT NULL CHECK (residential_status IN ('OWNED', 'RENTED', 'PARENTAL')),
    bureau_score INT CHECK (bureau_score BETWEEN 300 AND 900),
    bureau_score_category VARCHAR(30),
    calculated_foir_bps INT CHECK (calculated_foir_bps BETWEEN 0 AND 10000), -- Basis points (e.g. 4500 = 45.00%)
    declared_outside_p2p_debt_paise BIGINT NOT NULL DEFAULT 0 CHECK (declared_outside_p2p_debt_paise >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- Domain C & D: Loan Products, Applications & Risk Decisions
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS loan_products (
    id VARCHAR(50) PRIMARY KEY, -- e.g. "PRIME_PERSONAL_V1"
    name VARCHAR(100) NOT NULL,
    min_amount_paise BIGINT NOT NULL CHECK (min_amount_paise > 0),
    max_amount_paise BIGINT NOT NULL CHECK (max_amount_paise <= 100000000), -- Max ₹10L statutory borrower cap
    min_tenure_months INT NOT NULL CHECK (min_tenure_months >= 1),
    max_tenure_months INT NOT NULL CHECK (max_tenure_months <= 36),        -- Max 36M statutory cap
    min_interest_rate_bps INT NOT NULL, -- e.g. 1200 bps = 12.00%
    max_interest_rate_bps INT NOT NULL, -- e.g. 2400 bps = 24.00%
    platform_fee_bps INT NOT NULL,      -- e.g. 200 bps = 2.00%
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS loan_applications (
    id BIGSERIAL PRIMARY KEY,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    product_id VARCHAR(50) NOT NULL REFERENCES loan_products(id),
    requested_amount_paise BIGINT NOT NULL CHECK (requested_amount_paise > 0),
    requested_tenure_months INT NOT NULL CHECK (requested_tenure_months BETWEEN 1 AND 36),
    loan_purpose VARCHAR(100) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'SUBMITTED'
        CHECK (status IN ('SUBMITTED', 'UNDERWRITING', 'APPROVED', 'REJECTED', 'LISTED', 'FULLY_FUNDED', 'CANCELLED')),
    underwriting_score INT CHECK (underwriting_score BETWEEN 0 AND 1000),
    assigned_risk_grade VARCHAR(10) CHECK (assigned_risk_grade IN ('GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D', 'REJECT')),
    approved_amount_paise BIGINT CHECK (approved_amount_paise <= 100000000),
    approved_interest_rate_bps INT,
    approved_tenure_months INT CHECK (approved_tenure_months <= 36),
    monthly_emi_paise BIGINT CHECK (monthly_emi_paise >= 0),
    calculated_apr_bps INT, -- e.g. 1582 bps = 15.82% APR
    rejection_reason_code VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- Domain E: Marketplace Loans & P2P Allocation Subledger
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS loans (
    id BIGSERIAL PRIMARY KEY,
    application_id BIGINT NOT NULL UNIQUE REFERENCES loan_applications(id) ON DELETE RESTRICT,
    borrower_id BIGINT NOT NULL REFERENCES borrower_profiles(participant_id) ON DELETE RESTRICT,
    principal_amount_paise BIGINT NOT NULL CHECK (principal_amount_paise > 0),
    funded_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (funded_amount_paise >= 0),
    tenure_months INT NOT NULL CHECK (tenure_months BETWEEN 1 AND 36),
    interest_rate_bps INT NOT NULL CHECK (interest_rate_bps > 0),
    apr_bps INT NOT NULL CHECK (apr_bps > 0),
    monthly_emi_paise BIGINT NOT NULL CHECK (monthly_emi_paise > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'LISTED'
        CHECK (status IN ('LISTED', 'FULLY_FUNDED', 'COOLING_OFF', 'DISBURSED', 'ACTIVE', 'DELINQUENT_SMA', 'NPA', 'CLOSED', 'CANCELLED')),
    cooling_off_expires_at TIMESTAMP WITH TIME ZONE,
    disbursed_at TIMESTAMP WITH TIME ZONE,
    fineract_loan_id BIGINT,
    disbursement_utr VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Invariant: Funded amount can never exceed total sanctioned principal
    CONSTRAINT chk_loan_funding_bound CHECK (funded_amount_paise <= principal_amount_paise)
);

CREATE TABLE IF NOT EXISTS loan_allocations (
    id BIGSERIAL PRIMARY KEY,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    -- Statutory Rule: Max ₹50,000 (5,000,000 paise) by a single lender to a single borrower
    slice_amount_paise BIGINT NOT NULL CHECK (slice_amount_paise > 0 AND slice_amount_paise <= 5000000),
    allocation_status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL'
        CHECK (allocation_status IN ('PENDING_APPROVAL', 'APPROVED_BY_LENDER', 'ESIGNED', 'DISBURSED', 'CANCELLED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Prevent duplicate allocation mapping
    CONSTRAINT uq_loan_lender_allocation UNIQUE (loan_id, lender_id)
);

CREATE TABLE IF NOT EXISTS lender_approvals (
    id BIGSERIAL PRIMARY KEY,
    allocation_id BIGINT NOT NULL UNIQUE REFERENCES loan_allocations(id) ON DELETE RESTRICT,
    lender_id BIGINT NOT NULL REFERENCES lender_profiles(participant_id) ON DELETE RESTRICT,
    loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
    approved_slice_amount_paise BIGINT NOT NULL,
    approval_timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    signer_ip_address VARCHAR(45) NOT NULL,
    contract_version VARCHAR(20) NOT NULL
);

-- Indexes for high-performance querying
CREATE INDEX IF NOT EXISTS idx_participants_mobile ON participants(mobile_number);
CREATE INDEX IF NOT EXISTS idx_identity_pan_blind ON identity_records(pan_blind_index);
CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
CREATE INDEX IF NOT EXISTS idx_loan_allocations_loan ON loan_allocations(loan_id);
CREATE INDEX IF NOT EXISTS idx_loan_allocations_lender ON loan_allocations(lender_id);
