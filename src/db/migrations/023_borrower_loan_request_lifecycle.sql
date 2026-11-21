-- =============================================================================
-- Migration 023: Borrower Loan Request & Application Lifecycle Foundation
-- Phase 20: Comprehensive Borrower Loan Request Workflow, Eligibility Gates,
--           Operations Review Queue, Maker-Checker Dual Control & Immutable Audit
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--                      Paragraph 27: Aggregate Borrower Cap (₹10,00,000)
--                      Paragraph 29: Maximum Loan Tenure (36 Months)
--                      Paragraph 30: Borrower Self-Certification
--                      Model A: Manual Marketplace & Explicit Individual Lender Selection
-- =============================================================================

-- 1. Borrower Loan Requests
CREATE TABLE IF NOT EXISTS borrower_loan_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_number VARCHAR(64) NOT NULL UNIQUE,
    auth_user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    borrower_id BIGINT REFERENCES borrower_profiles(participant_id) ON DELETE SET NULL,
    
    -- Requested Loan Terms
    requested_amount_paise BIGINT NOT NULL CHECK (requested_amount_paise > 0 AND requested_amount_paise <= 100000000),
    requested_tenure_months INT NOT NULL CHECK (requested_tenure_months BETWEEN 1 AND 36),
    loan_purpose VARCHAR(100) NOT NULL,
    loan_description TEXT,
    supporting_documents JSONB DEFAULT '[]'::jsonb,
    
    -- Integration References (Prerequisites & Lineage)
    financial_profile_id UUID REFERENCES borrower_financial_profiles(id) ON DELETE SET NULL,
    underwriting_application_id UUID REFERENCES underwriting_applications(id) ON DELETE SET NULL,
    underwriting_assessment_id UUID REFERENCES underwriting_assessments(id) ON DELETE SET NULL,
    verification_case_id UUID REFERENCES verification_cases(id) ON DELETE SET NULL,
    
    -- Lifecycle State
    status VARCHAR(40) NOT NULL DEFAULT 'DRAFT' CHECK (
        status IN (
            'DRAFT',
            'READY_FOR_SUBMISSION',
            'SUBMITTED',
            'UNDER_OPERATIONS_REVIEW',
            'ADDITIONAL_INFORMATION_REQUIRED',
            'RETURNED_TO_BORROWER',
            'RESUBMITTED',
            'APPROVED_FOR_NEXT_STAGE',
            'REJECTED',
            'WITHDRAWN'
        )
    ),
    version INT NOT NULL DEFAULT 1,
    submitted_at TIMESTAMP WITH TIME ZONE,
    
    -- Reviewer & Maker-Checker Dual Control
    assigned_reviewer_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    maker_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    maker_recommendation VARCHAR(40) CHECK (
        maker_recommendation IS NULL OR maker_recommendation IN (
            'APPROVE_RECOMMENDATION',
            'DECLINE_RECOMMENDATION',
            'REQUEST_MORE_INFORMATION',
            'RETURN_TO_BORROWER'
        )
    ),
    maker_notes TEXT,
    maker_submitted_at TIMESTAMP WITH TIME ZONE,
    
    checker_user_id BIGINT REFERENCES auth_users(id) ON DELETE SET NULL,
    checker_decision VARCHAR(40) CHECK (
        checker_decision IS NULL OR checker_decision IN (
            'APPROVE_FOR_NEXT_STAGE',
            'REJECT'
        )
    ),
    checker_notes TEXT,
    checker_decided_at TIMESTAMP WITH TIME ZONE,
    
    -- Decision & Information Request Artifacts
    decision_reason TEXT,
    return_reason TEXT,
    information_requested_items JSONB DEFAULT '[]'::jsonb,
    information_provided_response TEXT,
    
    -- Borrower Explicit Statutory Consent
    borrower_consent_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    borrower_consent_timestamp TIMESTAMP WITH TIME ZONE,
    borrower_consent_version VARCHAR(64),
    borrower_consent_text TEXT,
    
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Indexes for Query Performance & Isolation
CREATE INDEX IF NOT EXISTS idx_blr_auth_user ON borrower_loan_requests(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_blr_status ON borrower_loan_requests(status);
CREATE INDEX IF NOT EXISTS idx_blr_ref_num ON borrower_loan_requests(reference_number);
CREATE INDEX IF NOT EXISTS idx_blr_created_at ON borrower_loan_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_blr_assigned_reviewer ON borrower_loan_requests(assigned_reviewer_id);

-- 2. Loan Request Lifecycle Audit Events (Immutable Lineage)
CREATE TABLE IF NOT EXISTS loan_request_lifecycle_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    loan_request_id UUID NOT NULL REFERENCES borrower_loan_requests(id) ON DELETE CASCADE,
    event_type VARCHAR(64) NOT NULL,
    actor_user_id BIGINT NOT NULL REFERENCES auth_users(id),
    actor_role VARCHAR(32) NOT NULL,
    from_status VARCHAR(40),
    to_status VARCHAR(40) NOT NULL,
    notes TEXT,
    is_internal_notes BOOLEAN NOT NULL DEFAULT FALSE,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_blr_events_req_id ON loan_request_lifecycle_events(loan_request_id);
CREATE INDEX IF NOT EXISTS idx_blr_events_created_at ON loan_request_lifecycle_events(created_at ASC);
CREATE INDEX IF NOT EXISTS idx_blr_events_actor ON loan_request_lifecycle_events(actor_user_id);
