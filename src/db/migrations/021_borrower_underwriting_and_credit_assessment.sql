-- =============================================================================
-- Migration 021: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
-- Phase 19: Explainable Underwriting, Affordability Math, Policy Versioning & Maker-Checker
-- Forward-only migration; preserves Migrations 001-020 immutable checksums.
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
--                      Responsible Lending Conduct & Fair Practices Code
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Underwriting Policy Versions (Deterministic, Auditable & Version-Controlled)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS underwriting_policy_versions (
    id VARCHAR(64) PRIMARY KEY,
    version_code VARCHAR(32) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    effective_from TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    min_net_monthly_income_paise BIGINT NOT NULL DEFAULT 2500000,          -- ₹25,000 min income
    max_dti_ratio_bps INT NOT NULL DEFAULT 5000,                          -- 50.00% max DTI
    min_disposable_income_paise BIGINT NOT NULL DEFAULT 1000000,          -- ₹10,000 min disposable
    max_requested_amount_paise BIGINT NOT NULL DEFAULT 100000000,         -- ₹10,00,000 statutory cap
    max_tenure_months INT NOT NULL DEFAULT 36,                            -- 36 months statutory cap
    min_employment_months INT NOT NULL DEFAULT 6,                         -- 6 months min employment
    rules_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed initial sandbox underwriting policy version
INSERT INTO underwriting_policy_versions (
    id, version_code, title, description,
    min_net_monthly_income_paise, max_dti_ratio_bps, min_disposable_income_paise,
    max_requested_amount_paise, max_tenure_months, min_employment_months,
    rules_config, is_active
) VALUES (
    'UW_POL_2025_V1',
    'v1.0.0-sandbox',
    'Bankscart Prime Retail Underwriting Policy 2025 (Sandbox Baseline)',
    'Standard deterministic rule-based credit evaluation and affordability policy pursuant to RBI NBFC-P2P Directions, 2025.',
    2500000,  -- ₹25,000
    5000,     -- 50.00%
    1000000,  -- ₹10,000
    100000000, -- ₹10,00,000
    36,       -- 36 months
    6,        -- 6 months
    '{
        "requireKycCompletion": true,
        "requireBankVerification": true,
        "maxPostLoanDtiBps": 6000,
        "minPostLoanDisposableIncomePaise": 500000,
        "riskClassificationThresholds": {
            "lowRiskMaxDtiBps": 3500,
            "moderateRiskMaxDtiBps": 5000,
            "highRiskMaxDtiBps": 6000
        }
    }'::jsonb,
    TRUE
)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Borrower Financial Profiles (Income, Employment & Household Baseline)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS borrower_financial_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id BIGINT NOT NULL UNIQUE REFERENCES auth_users(id) ON DELETE CASCADE,
    participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL,
    employment_type VARCHAR(32) NOT NULL CHECK (
        employment_type IN ('SALARIED', 'SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCER', 'OTHER')
    ),
    employer_name VARCHAR(255),
    employment_duration_months INT NOT NULL DEFAULT 0 CHECK (employment_duration_months >= 0),
    occupation_category VARCHAR(64),
    income_frequency VARCHAR(32) NOT NULL DEFAULT 'MONTHLY' CHECK (
        income_frequency IN ('MONTHLY', 'BI_WEEKLY', 'WEEKLY', 'IRREGULAR')
    ),
    gross_monthly_income_paise BIGINT NOT NULL DEFAULT 0 CHECK (gross_monthly_income_paise >= 0),
    net_monthly_income_paise BIGINT NOT NULL DEFAULT 0 CHECK (net_monthly_income_paise >= 0),
    other_monthly_income_paise BIGINT NOT NULL DEFAULT 0 CHECK (other_monthly_income_paise >= 0),
    monthly_household_expenses_paise BIGINT NOT NULL DEFAULT 0 CHECK (monthly_household_expenses_paise >= 0),
    monthly_rent_or_mortgage_paise BIGINT NOT NULL DEFAULT 0 CHECK (monthly_rent_or_mortgage_paise >= 0),
    monthly_other_expenses_paise BIGINT NOT NULL DEFAULT 0 CHECK (monthly_other_expenses_paise >= 0),
    dependents_count INT NOT NULL DEFAULT 0 CHECK (dependents_count >= 0),
    income_verification_status VARCHAR(32) NOT NULL DEFAULT 'UNVERIFIED' CHECK (
        income_verification_status IN ('UNVERIFIED', 'SELF_DECLARED', 'DOCUMENT_VERIFIED', 'BANK_STATEMENT_VERIFIED', 'REJECTED')
    ),
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_borrower_fin_profile_user ON borrower_financial_profiles(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_borrower_fin_profile_part ON borrower_financial_profiles(participant_id);

-- -----------------------------------------------------------------------------
-- 3. Borrower Income Sources (Detailed Granular Breakdown)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS borrower_income_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    financial_profile_id UUID NOT NULL REFERENCES borrower_financial_profiles(id) ON DELETE CASCADE,
    source_name VARCHAR(128) NOT NULL,
    income_type VARCHAR(32) NOT NULL CHECK (
        income_type IN ('PRIMARY_SALARY', 'SECONDARY_JOB', 'BUSINESS_PROFIT', 'RENTAL_INCOME', 'PENSION', 'INVESTMENT_RETURNS', 'OTHER')
    ),
    monthly_amount_paise BIGINT NOT NULL CHECK (monthly_amount_paise > 0),
    verification_status VARCHAR(32) NOT NULL DEFAULT 'UNVERIFIED' CHECK (
        verification_status IN ('UNVERIFIED', 'VERIFIED', 'REJECTED')
    ),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_income_sources_profile ON borrower_income_sources(financial_profile_id);

-- -----------------------------------------------------------------------------
-- 4. Borrower Liabilities (Existing Loans, EMIs & Credit Card Obligations)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS borrower_liabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    financial_profile_id UUID NOT NULL REFERENCES borrower_financial_profiles(id) ON DELETE CASCADE,
    lender_name VARCHAR(128) NOT NULL,
    liability_type VARCHAR(32) NOT NULL CHECK (
        liability_type IN ('PERSONAL_LOAN', 'HOME_LOAN', 'AUTO_LOAN', 'EDUCATION_LOAN', 'CREDIT_CARD_EMI', 'OTHER_EMI')
    ),
    outstanding_principal_paise BIGINT NOT NULL DEFAULT 0 CHECK (outstanding_principal_paise >= 0),
    monthly_emi_paise BIGINT NOT NULL CHECK (monthly_emi_paise >= 0),
    remaining_tenure_months INT NOT NULL DEFAULT 0 CHECK (remaining_tenure_months >= 0),
    verification_status VARCHAR(32) NOT NULL DEFAULT 'SELF_DECLARED' CHECK (
        verification_status IN ('SELF_DECLARED', 'BUREAU_VERIFIED', 'BANK_STATEMENT_VERIFIED')
    ),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_liabilities_profile ON borrower_liabilities(financial_profile_id);

-- -----------------------------------------------------------------------------
-- 5. Underwriting Applications (Application Assessment Lifecycle)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS underwriting_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    participant_id BIGINT REFERENCES participants(id) ON DELETE SET NULL,
    financial_profile_id UUID REFERENCES borrower_financial_profiles(id) ON DELETE RESTRICT,
    requested_amount_paise BIGINT NOT NULL CHECK (requested_amount_paise > 0),
    requested_tenure_months INT NOT NULL CHECK (requested_tenure_months BETWEEN 1 AND 36),
    loan_purpose VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (
        status IN (
            'DRAFT',
            'SUBMITTED',
            'DATA_COLLECTION',
            'ASSESSMENT_PENDING',
            'ASSESSMENT_COMPLETED',
            'MANUAL_REVIEW',
            'UNDERWRITER_RECOMMENDED',
            'CHECKER_REVIEW',
            'DECISION_RECORDED'
        )
    ),
    decision_outcome VARCHAR(32) CHECK (
        decision_outcome IN (
            'APPROVE_RECOMMENDATION',
            'DECLINE_RECOMMENDATION',
            'REQUEST_MORE_INFORMATION',
            'MANUAL_REVIEW_REQUIRED',
            'INELIGIBLE',
            'ASSESSMENT_INCOMPLETE'
        )
    ),
    policy_version_id VARCHAR(64) REFERENCES underwriting_policy_versions(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_uw_apps_user ON underwriting_applications(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_uw_apps_status ON underwriting_applications(status);

-- -----------------------------------------------------------------------------
-- 6. Underwriting Assessments (Explainable Calculations, Rules & Lineage)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS underwriting_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id UUID NOT NULL REFERENCES underwriting_applications(id) ON DELETE CASCADE,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    policy_version_id VARCHAR(64) NOT NULL REFERENCES underwriting_policy_versions(id),
    assessment_version INT NOT NULL DEFAULT 1,
    total_verified_monthly_income_paise BIGINT NOT NULL,
    total_other_income_paise BIGINT NOT NULL,
    total_monthly_expenses_paise BIGINT NOT NULL,
    existing_monthly_debt_obligations_paise BIGINT NOT NULL,
    indicative_proposed_monthly_emi_paise BIGINT NOT NULL,
    dti_ratio_bps INT NOT NULL,
    post_loan_dti_ratio_bps INT NOT NULL,
    current_disposable_income_paise BIGINT NOT NULL,
    post_loan_disposable_income_paise BIGINT NOT NULL,
    risk_classification VARCHAR(32) NOT NULL CHECK (
        risk_classification IN (
            'LOW_RISK',
            'MODERATE_RISK',
            'HIGH_RISK',
            'INSUFFICIENT_DATA',
            'MANUAL_REVIEW_REQUIRED'
        )
    ),
    internal_score INT CHECK (internal_score BETWEEN 300 AND 900),
    score_label VARCHAR(128) NOT NULL DEFAULT 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
    rule_results JSONB NOT NULL DEFAULT '[]'::jsonb,
    positive_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
    negative_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
    missing_information JSONB NOT NULL DEFAULT '[]'::jsonb,
    recommendation VARCHAR(32) NOT NULL CHECK (
        recommendation IN (
            'APPROVE_RECOMMENDATION',
            'DECLINE_RECOMMENDATION',
            'REQUEST_MORE_INFORMATION',
            'MANUAL_REVIEW_REQUIRED',
            'INELIGIBLE',
            'ASSESSMENT_INCOMPLETE'
        )
    ),
    is_latest BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_uw_assessments_app ON underwriting_assessments(application_id);
CREATE INDEX IF NOT EXISTS idx_uw_assessments_user ON underwriting_assessments(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_uw_assessments_latest ON underwriting_assessments(is_latest);

-- -----------------------------------------------------------------------------
-- 7. Underwriting Review Events (Audit Trail & Maker-Checker Decisions)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS underwriting_review_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id UUID NOT NULL REFERENCES underwriting_applications(id) ON DELETE CASCADE,
    assessment_id UUID REFERENCES underwriting_assessments(id) ON DELETE SET NULL,
    action_type VARCHAR(32) NOT NULL CHECK (
        action_type IN (
            'APPLICATION_SUBMITTED',
            'ASSESSMENT_EXECUTED',
            'INFO_REQUESTED',
            'INFO_SUBMITTED',
            'MAKER_RECOMMENDED',
            'CHECKER_APPROVED',
            'CHECKER_REJECTED',
            'OVERRIDE_RECORDED',
            'REASSESSMENT_TRIGGERED'
        )
    ),
    actor_user_id BIGINT REFERENCES auth_users(id),
    actor_role VARCHAR(32) NOT NULL,
    previous_status VARCHAR(32),
    new_status VARCHAR(32) NOT NULL,
    reason TEXT,
    notes TEXT,
    action_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_uw_review_events_app ON underwriting_review_events(application_id);
CREATE INDEX IF NOT EXISTS idx_uw_review_events_action ON underwriting_review_events(action_type);
