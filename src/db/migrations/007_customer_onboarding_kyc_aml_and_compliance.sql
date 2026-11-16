-- =============================================================================
-- Migration 007: Customer Onboarding, KYC/AML, Identity Verification,
-- Consent Management, Grievance Redressal and Compliance Operations
-- Fulfills: 
--   1. RBI NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)
--   2. RBI KYC Directions, 2025 (RBI/DOR/2025-26/361)
--   3. Prevention of Money-laundering Act, 2002 & PML Rules (Rule 9)
--   4. Digital Personal Data Protection Act, 2023 (DPDP Act)
--   5. UAPA Section 51A & UNSC Sanctions Screening
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Domain 1: Customer Onboarding Applications & Progressive Lifecycle
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS customer_onboarding_applications (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    application_type VARCHAR(30) NOT NULL CHECK (application_type IN ('BORROWER_INDIVIDUAL', 'LENDER_INDIVIDUAL', 'BORROWER_BUSINESS')),
    current_stage VARCHAR(30) NOT NULL DEFAULT 'REGISTRATION' CHECK (
        current_stage IN (
            'REGISTRATION', 'CONTACT_VERIFICATION', 'PERSONAL_PROFILE',
            'IDENTITY_VERIFICATION', 'ADDRESS_VERIFICATION', 'BANK_VERIFICATION',
            'FINANCIAL_PROFILE', 'DOCUMENT_SUBMISSION', 'CONSENT_CAPTURE',
            'COMPLIANCE_REVIEW', 'VERIFIED', 'REJECTED'
        )
    ),
    status VARCHAR(35) NOT NULL DEFAULT 'REGISTRATION_STARTED' CHECK (
        status IN (
            'REGISTRATION_STARTED', 'CONTACT_VERIFICATION_PENDING', 'CONTACT_VERIFIED',
            'PROFILE_INCOMPLETE', 'KYC_PENDING', 'KYC_IN_PROGRESS',
            'KYC_REVIEW_REQUIRED', 'KYC_VERIFIED', 'KYC_REJECTED',
            'EDD_PENDING', 'EDD_IN_PROGRESS', 'RESTRICTED', 'SUSPENDED', 'CLOSED'
        )
    ),
    is_resumable BOOLEAN NOT NULL DEFAULT TRUE,
    draft_payload JSONB DEFAULT '{}'::jsonb,
    kyc_risk_category VARCHAR(10) DEFAULT 'LOW' CHECK (kyc_risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
    assigned_compliance_officer_id BIGINT,
    rejection_reason_code VARCHAR(50),
    rejection_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_onboarding_apps_participant ON customer_onboarding_applications(participant_id);
CREATE INDEX IF NOT EXISTS idx_onboarding_apps_status ON customer_onboarding_applications(status);

-- -----------------------------------------------------------------------------
-- Domain 2: Customer Personal Profiles & Address Verification
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS customer_profiles (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL UNIQUE REFERENCES participants(id) ON DELETE RESTRICT,
    first_name VARCHAR(100) NOT NULL,
    middle_name VARCHAR(100),
    last_name VARCHAR(100) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(20) CHECK (gender IN ('MALE', 'FEMALE', 'TRANSGENDER', 'OTHER')),
    father_or_spouse_name VARCHAR(200),
    marital_status VARCHAR(30) CHECK (marital_status IN ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED')),
    occupation_type VARCHAR(50) NOT NULL,
    source_of_funds VARCHAR(100) NOT NULL,
    annual_income_paise BIGINT NOT NULL DEFAULT 0 CHECK (annual_income_paise >= 0),
    pep_declaration BOOLEAN NOT NULL DEFAULT FALSE,
    is_politically_exposed BOOLEAN NOT NULL DEFAULT FALSE,
    residential_status VARCHAR(50) NOT NULL DEFAULT 'RESIDENT_INDIAN' CHECK (residential_status IN ('RESIDENT_INDIAN', 'NRI', 'PIO')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customer_addresses (
    id BIGSERIAL PRIMARY KEY,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    address_type VARCHAR(30) NOT NULL CHECK (address_type IN ('CURRENT', 'PERMANENT', 'REGISTERED_OFFICE', 'COMMUNICATION')),
    line_1 VARCHAR(255) NOT NULL,
    line_2 VARCHAR(255),
    landmark VARCHAR(100),
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    pincode VARCHAR(10) NOT NULL,
    country VARCHAR(50) NOT NULL DEFAULT 'INDIA',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ovd_document_id VARCHAR(100),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_participant ON customer_addresses(participant_id);

-- -----------------------------------------------------------------------------
-- Domain 3: Secure Document Vault & Verification Requests
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS kyc_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    document_type VARCHAR(50) NOT NULL CHECK (
        document_type IN (
            'PAN_CARD', 'AADHAAR_FRONT', 'AADHAAR_BACK', 'PASSPORT', 'VOTER_ID',
            'DRIVING_LICENSE', 'BANK_STATEMENT', 'SALARY_SLIP', 'ITR_V',
            'CA_NETWORTH_CERTIFICATE', 'BOARD_RESOLUTION', 'GST_CERTIFICATE', 'PARTNERSHIP_DEED'
        )
    ),
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760), -- Max 10MB
    file_hash_sha256 VARCHAR(64) NOT NULL,
    storage_vault_path VARCHAR(500) NOT NULL,
    is_encrypted BOOLEAN NOT NULL DEFAULT TRUE,
    encryption_algorithm VARCHAR(50) NOT NULL DEFAULT 'AES-256-GCM',
    malware_scan_status VARCHAR(20) NOT NULL DEFAULT 'CLEAN' CHECK (malware_scan_status IN ('CLEAN', 'INFECTED', 'PENDING', 'SKIPPED')),
    verification_status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED')),
    verified_by_user_id BIGINT,
    verified_at TIMESTAMP WITH TIME ZONE,
    expiry_date DATE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_kyc_docs_participant ON kyc_documents(participant_id);

CREATE TABLE IF NOT EXISTS identity_verification_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    verification_type VARCHAR(30) NOT NULL CHECK (verification_type IN ('PAN', 'AADHAAR_XML', 'CKYCR', 'DIGILOCKER', 'PASSPORT', 'DRIVING_LICENSE')),
    provider_name VARCHAR(50) NOT NULL,
    provider_reference_id VARCHAR(100),
    status VARCHAR(35) NOT NULL DEFAULT 'INITIATED' CHECK (
        status IN ('INITIATED', 'PENDING_PROVIDER', 'SUCCESS', 'FAILED', 'NAME_MISMATCH', 'INVALID_IDENTIFIER', 'TIMEOUT', 'MANUAL_REVIEW_REQUIRED')
    ),
    match_score INT CHECK (match_score BETWEEN 0 AND 100),
    input_identifier_masked VARCHAR(50) NOT NULL,
    response_summary JSONB DEFAULT '{}'::jsonb,
    error_code VARCHAR(50),
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_id_verif_participant ON identity_verification_requests(participant_id);

CREATE TABLE IF NOT EXISTS bank_verification_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    account_number_masked VARCHAR(30) NOT NULL,
    ifsc_code VARCHAR(11) NOT NULL,
    declared_holder_name VARCHAR(200) NOT NULL,
    provider_name VARCHAR(50) NOT NULL,
    provider_reference_id VARCHAR(100),
    penny_drop_status VARCHAR(35) NOT NULL DEFAULT 'PENDING' CHECK (
        penny_drop_status IN ('PENDING', 'SUCCESS', 'FAILED', 'NAME_MISMATCH', 'INVALID_IFSC', 'ACCOUNT_BLOCKED')
    ),
    penny_drop_utr VARCHAR(64),
    registered_account_name VARCHAR(200),
    name_match_score INT CHECK (name_match_score BETWEEN 0 AND 100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_bank_verif_participant ON bank_verification_requests(participant_id);

-- -----------------------------------------------------------------------------
-- Domain 4: Business Customers & Beneficial Ownership (PMLA Rule 9)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS business_entities (
    id BIGSERIAL PRIMARY KEY,
    borrower_participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    legal_business_name VARCHAR(255) NOT NULL,
    trade_name VARCHAR(255),
    constitution_type VARCHAR(40) NOT NULL CHECK (
        constitution_type IN ('SOLE_PROPRIETORSHIP', 'PARTNERSHIP_FIRM', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'TRUST_SOCIETY')
    ),
    cin_or_llpin VARCHAR(50),
    gstin VARCHAR(15),
    business_pan_masked VARCHAR(10) NOT NULL,
    date_of_incorporation DATE NOT NULL,
    nature_of_business VARCHAR(100) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS beneficial_owners (
    id BIGSERIAL PRIMARY KEY,
    business_entity_id BIGINT NOT NULL REFERENCES business_entities(id) ON DELETE CASCADE,
    full_legal_name VARCHAR(200) NOT NULL,
    pan_masked VARCHAR(10) NOT NULL,
    aadhaar_masked VARCHAR(14) NOT NULL, -- UIDAI Masked only (XXXX-XXXX-1234)
    ownership_percentage_bps INT NOT NULL CHECK (ownership_percentage_bps BETWEEN 0 AND 10000), -- 1000 = 10.00%
    voting_rights_percentage_bps INT NOT NULL CHECK (voting_rights_percentage_bps BETWEEN 0 AND 10000),
    is_controlling_person BOOLEAN NOT NULL DEFAULT FALSE,
    is_pep BOOLEAN NOT NULL DEFAULT FALSE,
    kyc_verification_status VARCHAR(30) NOT NULL DEFAULT 'PENDING' CHECK (kyc_verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_bo_business_entity ON beneficial_owners(business_entity_id);

-- -----------------------------------------------------------------------------
-- Domain 5: AML Screening (Sanctions & PEP) & Compliance Cases
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS aml_screening_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    screening_type VARCHAR(30) NOT NULL CHECK (screening_type IN ('SANCTIONS', 'PEP', 'ADVERSE_MEDIA', 'GLOBAL_WATCHLIST')),
    provider_name VARCHAR(50) NOT NULL,
    list_sources VARCHAR(200) NOT NULL, -- e.g. 'UN_1267,UN_1988,MHA_UAPA'
    screening_mode VARCHAR(20) NOT NULL DEFAULT 'SANDBOX',
    match_status VARCHAR(30) NOT NULL DEFAULT 'NO_MATCH' CHECK (match_status IN ('NO_MATCH', 'POTENTIAL_MATCH', 'CONFIRMED_MATCH', 'FALSE_POSITIVE')),
    match_confidence_score INT CHECK (match_confidence_score BETWEEN 0 AND 100),
    matched_entity_details JSONB DEFAULT '{}'::jsonb,
    reviewer_decision VARCHAR(30) DEFAULT 'PENDING_REVIEW' CHECK (reviewer_decision IN ('CLEARED', 'ESCALATED_EDD', 'REJECTED', 'PENDING_REVIEW')),
    reviewer_notes TEXT,
    reviewed_by_user_id BIGINT,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_aml_screening_participant ON aml_screening_requests(participant_id);

CREATE TABLE IF NOT EXISTS compliance_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    case_type VARCHAR(45) NOT NULL CHECK (
        case_type IN (
            'KYC_REVIEW', 'PEP_EVALUATION', 'SANCTIONS_POTENTIAL_MATCH',
            'EDD_ONBOARDING', 'HIGH_RISK_CUSTOMER', 'PERIODIC_REVIEW',
            'BENEFICIAL_OWNERSHIP_UNRESOLVED'
        )
    ),
    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (
        status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'CHECKER_APPROVED', 'REJECTED', 'ESCALATED', 'CLOSED')
    ),
    maker_user_id BIGINT,
    maker_recommendation VARCHAR(30) CHECK (maker_recommendation IN ('APPROVE', 'REJECT', 'REQUEST_MORE_DOCS', 'ESCALATE_TO_GRO')),
    maker_notes TEXT,
    maker_timestamp TIMESTAMP WITH TIME ZONE,
    checker_user_id BIGINT,
    checker_decision VARCHAR(30) CHECK (checker_decision IN ('APPROVED', 'OVERRULED_REJECT', 'RETURNED_TO_MAKER')),
    checker_notes TEXT,
    checker_timestamp TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Segregation of Duties: Maker and Checker cannot be the same user on final approval
    CONSTRAINT chk_maker_checker_distinct CHECK (
        (status != 'CHECKER_APPROVED') OR (maker_user_id IS NULL) OR (checker_user_id IS NULL) OR (maker_user_id != checker_user_id)
    )
);

CREATE INDEX IF NOT EXISTS idx_compliance_cases_participant ON compliance_cases(participant_id);
CREATE INDEX IF NOT EXISTS idx_compliance_cases_status ON compliance_cases(status);

CREATE TABLE IF NOT EXISTS compliance_case_actions (
    id BIGSERIAL PRIMARY KEY,
    case_id UUID NOT NULL REFERENCES compliance_cases(id) ON DELETE CASCADE,
    action_type VARCHAR(35) NOT NULL CHECK (
        action_type IN ('CASE_CREATED', 'ASSIGNED', 'DOCS_REQUESTED', 'MAKER_SUBMITTED', 'CHECKER_APPROVED', 'CHECKER_REJECTED', 'ESCALATED', 'CASE_CLOSED')
    ),
    performed_by_user_id BIGINT NOT NULL,
    action_payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_compliance_actions_case ON compliance_case_actions(case_id);

-- -----------------------------------------------------------------------------
-- Domain 6: Purpose-Specific Consent Management (DPDP Act 2023)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS consent_purposes (
    purpose_code VARCHAR(50) PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
    applicable_party VARCHAR(20) NOT NULL CHECK (applicable_party IN ('BORROWER', 'LENDER', 'ALL')),
    version VARCHAR(20) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customer_consent_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    purpose_code VARCHAR(50) NOT NULL REFERENCES consent_purposes(purpose_code),
    consent_version VARCHAR(20) NOT NULL,
    consent_text_sha256 VARCHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'GRANTED' CHECK (status IN ('GRANTED', 'WITHDRAWN', 'EXPIRED')),
    granted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    withdrawn_at TIMESTAMP WITH TIME ZONE,
    ip_address VARCHAR(45),
    user_agent TEXT,
    channel VARCHAR(30) NOT NULL DEFAULT 'WEB_PORTAL' CHECK (channel IN ('WEB_PORTAL', 'MOBILE_APP', 'BRANCH_ASSISTED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consent_records_participant ON customer_consent_records(participant_id);

-- -----------------------------------------------------------------------------
-- Domain 7: Customer Grievance Redressal (RBI P2P Directions §13)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS grievance_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number VARCHAR(30) NOT NULL UNIQUE,
    participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE RESTRICT,
    category VARCHAR(40) NOT NULL CHECK (
        category IN ('KYC_VERIFICATION', 'UNAUTHORIZED_DISCLOSURE', 'RECOVERY_HARASSMENT', 'DISPUTED_CHARGES', 'DATA_PRIVACY_REQUEST', 'OTHER')
    ),
    subject VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'SUBMITTED' CHECK (
        status IN ('SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'RESOLVED', 'ESCALATED_OMBUDSMAN', 'CLOSED')
    ),
    priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH', 'URGENT')),
    gro_assigned_user_id BIGINT,
    resolution_summary TEXT,
    acknowledgment_due_at TIMESTAMP WITH TIME ZONE,
    resolution_due_at TIMESTAMP WITH TIME ZONE,
    resolved_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_grievance_participant ON grievance_tickets(participant_id);
CREATE INDEX IF NOT EXISTS idx_grievance_status ON grievance_tickets(status);

-- -----------------------------------------------------------------------------
-- Seed Standard Purpose-Specific Consents (DPDP Act 2023)
-- -----------------------------------------------------------------------------

INSERT INTO consent_purposes (purpose_code, title, description, is_mandatory, applicable_party, version)
VALUES
    ('TERMS_OF_SERVICE', 'Platform Terms of Service', 'Terms governing usage of LenDenClub P2P platform.', TRUE, 'ALL', 'v1.0'),
    ('PRIVACY_POLICY', 'Data Privacy Notice', 'Notice explaining personal data collection, processing, and retention under DPDP Act 2023.', TRUE, 'ALL', 'v1.0'),
    ('KYC_PROCESSING', 'KYC & Identity Verification', 'Authorization to process identity documents for Customer Identification Procedures.', TRUE, 'ALL', 'v1.0'),
    ('PAN_VERIFICATION', 'PAN Database Verification', 'Authorization to verify PAN coordinates against NSDL / Income Tax issuing database.', TRUE, 'ALL', 'v1.0'),
    ('BANK_VERIFICATION', 'Bank Account Verification', 'Authorization to execute penny-drop verification for account holder name matching.', TRUE, 'ALL', 'v1.0'),
    ('BUREAU_INQUIRY', 'Credit Bureau Inquiry', 'Authorization to query credit information companies (CIBIL/Experian) for underwriting.', TRUE, 'BORROWER', 'v1.0'),
    ('CREDIT_REPORTING', 'Credit Information Reporting', 'Consent to report loan performance and repayments to CICs under CICRA 2005.', TRUE, 'BORROWER', 'v1.0'),
    ('MARKETPLACE_ANONYMOUS_LISTING', 'Model A Anonymous Marketplace Listing', 'Consent to list credit profile and loan purpose anonymously in marketplace.', TRUE, 'BORROWER', 'v1.0'),
    ('LENDER_MODEL_A_DECLARATION', 'Lender Statutory Risk Declaration', 'Affirmative declaration acknowledging capital at risk and non-guaranteed debt.', TRUE, 'LENDER', 'v1.0'),
    ('COMMUNICATION_CHANNELS', 'Transactional & Servicing Communications', 'Consent to receive transactional updates via registered SMS, email, and portal.', TRUE, 'ALL', 'v1.0'),
    ('MARKETING_OPT_IN', 'Promotional & Product Updates', 'Optional consent to receive promotional newsletters and marketplace highlights.', FALSE, 'ALL', 'v1.0')
ON CONFLICT (purpose_code) DO NOTHING;
