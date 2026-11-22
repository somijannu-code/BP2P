-- =============================================================================
-- Migration 024: Borrower Loan Request Aggregate Exposure Hardening
-- Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
--                      Paragraph 27: Cross-Platform Aggregate Borrower Limit (₹10,00,000)
--                      Paragraph 30: Borrower Self-Certification
-- Mandate: Explicit persistence and tracking of declared external P2P borrowings
--          and total projected P2P aggregate exposure on loan requests.
-- =============================================================================

ALTER TABLE borrower_loan_requests
    ADD COLUMN IF NOT EXISTS declared_other_p2p_exposure_paise BIGINT NOT NULL DEFAULT 0 CHECK (declared_other_p2p_exposure_paise >= 0),
    ADD COLUMN IF NOT EXISTS total_projected_p2p_exposure_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_projected_p2p_exposure_paise >= 0);

CREATE INDEX IF NOT EXISTS idx_loan_req_auth_user_status ON borrower_loan_requests(auth_user_id, status);
CREATE INDEX IF NOT EXISTS idx_loan_req_projected_exposure ON borrower_loan_requests(total_projected_p2p_exposure_paise);
