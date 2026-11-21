-- =============================================================================
-- Migration 022: Cross-Platform P2P Aggregate Cap & Audit Hardening
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025 §6(1)(ii)
-- Mandate: Borrower aggregate borrowing across all P2P platforms <= ₹10,00,000
-- =============================================================================

-- 1. Enhance Borrower Financial Profiles with Cross-Platform P2P Declarations
ALTER TABLE borrower_financial_profiles
    ADD COLUMN IF NOT EXISTS declared_other_p2p_outstanding_paise BIGINT NOT NULL DEFAULT 0 CHECK (declared_other_p2p_outstanding_paise >= 0),
    ADD COLUMN IF NOT EXISTS p2p_borrowing_declaration_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_DECLARATION' CHECK (
        p2p_borrowing_declaration_status IN ('PENDING_DECLARATION', 'SELF_DECLARED', 'CERTIFIED_BY_BORROWER')
    ),
    ADD COLUMN IF NOT EXISTS p2p_borrowing_declaration_text TEXT,
    ADD COLUMN IF NOT EXISTS p2p_borrowing_declaration_date TIMESTAMP WITH TIME ZONE;

-- 2. Enhance Underwriting Applications with Aggregate P2P Exposure Accounting
ALTER TABLE underwriting_applications
    ADD COLUMN IF NOT EXISTS existing_p2p_outstanding_paise BIGINT NOT NULL DEFAULT 0 CHECK (existing_p2p_outstanding_paise >= 0),
    ADD COLUMN IF NOT EXISTS declared_other_p2p_outstanding_paise BIGINT NOT NULL DEFAULT 0 CHECK (declared_other_p2p_outstanding_paise >= 0),
    ADD COLUMN IF NOT EXISTS total_projected_p2p_exposure_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_projected_p2p_exposure_paise >= 0),
    ADD COLUMN IF NOT EXISTS p2p_cross_platform_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS p2p_declaration_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_DECLARATION' CHECK (
        p2p_declaration_status IN ('PENDING_DECLARATION', 'SELF_DECLARED', 'CERTIFIED_BY_BORROWER')
    );

-- 3. Index for Aggregate Exposure Inquiries
CREATE INDEX IF NOT EXISTS idx_uw_app_projected_exposure ON underwriting_applications(total_projected_p2p_exposure_paise);
CREATE INDEX IF NOT EXISTS idx_uw_app_p2p_decl_status ON underwriting_applications(p2p_declaration_status);
