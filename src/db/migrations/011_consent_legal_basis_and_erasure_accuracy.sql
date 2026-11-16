-- =============================================================================
-- Migration 011: Purpose-by-Purpose Legal-Basis Refinement & Erasure Accuracy
-- Phase 7.2.3: Replaces blanket classifications with verified legal bases under:
--   1. DPDP Act, 2023 Sections 4, 5, 6, 8(7), 12(3) & G.S.R. 843(E)
--   2. PMLA 2002 Section 12 & PML Rules 2005 Rule 9
--   3. RBI KYC Master Directions 2016 (updated 2025) Sections 15, 16, 58
--   4. RBI NBFC-P2P Master Directions 2017/2025 Paragraphs 10, 15, 17, 18, 39, 40
--   5. Credit Information Companies (Regulation) Act, 2005 (CICRA) Sections 15, 20
--   6. Indian Contract Act, 1872 Sections 10, 37
-- =============================================================================

-- 1. Enhance consent_purposes with verified classification fields
ALTER TABLE consent_purposes
  DROP CONSTRAINT IF EXISTS consent_purposes_processing_legal_basis_check;

ALTER TABLE consent_purposes
  ADD CONSTRAINT consent_purposes_processing_legal_basis_check
    CHECK (processing_legal_basis IN (
      'LEGAL_OBLIGATION',
      'CONTRACTUAL_NECESSITY',
      'CONSENT',
      'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW',
      'NOT_CURRENTLY_ACTIVE',
      'LEGAL_REVIEW_REQUIRED',
      'PROCESSING_REQUIRED_BY_LAW',
      'CONSENT_BASED'
    ));

ALTER TABLE consent_purposes
  ADD COLUMN IF NOT EXISTS legal_basis_status VARCHAR(50) DEFAULT 'LEGAL_REVIEW_REQUIRED'
    CHECK (legal_basis_status IN (
      'VERIFIED_LEGAL_OBLIGATION',
      'VERIFIED_CONTRACTUAL_NECESSITY',
      'VERIFIED_CONSENT',
      'INTERNAL_POLICY',
      'NOT_CURRENTLY_ACTIVE',
      'LEGAL_REVIEW_REQUIRED'
    )),
  ADD COLUMN IF NOT EXISTS statutory_legal_source TEXT,
  ADD COLUMN IF NOT EXISTS contract_reference TEXT,
  ADD COLUMN IF NOT EXISTS audited_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- 2. Populate verified legal classifications across all 11 purposes

-- Purpose 1: KYC_PROCESSING -> VERIFIED_LEGAL_OBLIGATION
UPDATE consent_purposes
SET
  processing_legal_basis = 'LEGAL_OBLIGATION',
  legal_basis_status = 'VERIFIED_LEGAL_OBLIGATION',
  withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW',
  statutory_legal_source = 'PMLA 2002 Section 12(1)(c)/(e), PML Rules 2005 Rule 9, and RBI KYC Master Directions 2016/2025 Sections 15, 16 & 58',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'KYC_PROCESSING';

-- Purpose 2: PAN_VERIFICATION -> VERIFIED_LEGAL_OBLIGATION
UPDATE consent_purposes
SET
  processing_legal_basis = 'LEGAL_OBLIGATION',
  legal_basis_status = 'VERIFIED_LEGAL_OBLIGATION',
  withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW',
  statutory_legal_source = 'Income Tax Act 1961 Section 139A & Rule 114B; PML Rules 2005 Rule 9(4); RBI Master Direction - KYC Direction, 2016 §16(a)',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'PAN_VERIFICATION';

-- Purpose 3: BANK_VERIFICATION -> VERIFIED_LEGAL_OBLIGATION
UPDATE consent_purposes
SET
  processing_legal_basis = 'LEGAL_OBLIGATION',
  legal_basis_status = 'VERIFIED_LEGAL_OBLIGATION',
  withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW',
  statutory_legal_source = 'RBI NBFC-P2P Master Directions 2017/2025 Paragraph 18 (Escrow Account Mechanism fund routing mandate) & PML Rules Rule 9',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'BANK_VERIFICATION';

-- Purpose 4: BUREAU_INQUIRY -> VERIFIED_CONSENT (Statutorily Conditioned Consent under CICRA §20)
UPDATE consent_purposes
SET
  processing_legal_basis = 'CONSENT',
  legal_basis_status = 'VERIFIED_CONSENT',
  withdrawal_behavior = 'ALLOW_SELF_SERVICE',
  statutory_legal_source = 'Credit Information Companies (Regulation) Act, 2005 (CICRA) Section 20(1) & CIC Rules; RBI NBFC-P2P Directions Paragraph 15(1)(ii)',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'BUREAU_INQUIRY';

-- Purpose 5: CREDIT_REPORTING -> VERIFIED_LEGAL_OBLIGATION (with loan agreement consent clause)
UPDATE consent_purposes
SET
  processing_legal_basis = 'LEGAL_OBLIGATION',
  legal_basis_status = 'VERIFIED_LEGAL_OBLIGATION',
  withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW',
  statutory_legal_source = 'CICRA 2005 Section 15(1) & (2); RBI NBFC-P2P Master Directions Paragraph 39',
  contract_reference = 'Loan Agreement §12 (CIC Reporting Clause pursuant to RBI NBFC-P2P Directions Paragraph 39)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'CREDIT_REPORTING';

-- Purpose 6: MARKETPLACE_ANONYMOUS_LISTING -> VERIFIED_CONTRACTUAL_NECESSITY
UPDATE consent_purposes
SET
  processing_legal_basis = 'CONTRACTUAL_NECESSITY',
  legal_basis_status = 'VERIFIED_CONTRACTUAL_NECESSITY',
  withdrawal_behavior = 'CONTRACTUAL_TERMINATION_REQUIRED',
  statutory_legal_source = 'RBI NBFC-P2P Master Directions Paragraph 40(1) & (2) (Transparency & Disclosures)',
  contract_reference = 'Borrower Marketplace Listing Terms §4 (Performance of requested P2P borrowing service)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'MARKETPLACE_ANONYMOUS_LISTING';

-- Purpose 7: LENDER_MODEL_A_DECLARATION -> VERIFIED_LEGAL_OBLIGATION
UPDATE consent_purposes
SET
  processing_legal_basis = 'LEGAL_OBLIGATION',
  legal_basis_status = 'VERIFIED_LEGAL_OBLIGATION',
  withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW',
  statutory_legal_source = 'RBI NBFC-P2P Master Directions 2017/2025 Paragraph 10(1) & Paragraph 17 (Prudential Limits & Participant Declarations)',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'LENDER_MODEL_A_DECLARATION';

-- Purpose 8: TERMS_OF_SERVICE -> VERIFIED_CONTRACTUAL_NECESSITY
UPDATE consent_purposes
SET
  processing_legal_basis = 'CONTRACTUAL_NECESSITY',
  legal_basis_status = 'VERIFIED_CONTRACTUAL_NECESSITY',
  withdrawal_behavior = 'CONTRACTUAL_TERMINATION_REQUIRED',
  statutory_legal_source = 'Indian Contract Act, 1872 Section 10 & Section 37',
  contract_reference = 'Platform Master Terms of Service §3 (Core Service Performance)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'TERMS_OF_SERVICE';

-- Purpose 9: PRIVACY_POLICY -> INTERNAL_POLICY (Proof of Notice Delivery under DPDP §5)
UPDATE consent_purposes
SET
  processing_legal_basis = 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW',
  legal_basis_status = 'INTERNAL_POLICY',
  withdrawal_behavior = 'CONTRACTUAL_TERMINATION_REQUIRED',
  statutory_legal_source = 'DPDP Act 2023 Section 5 (Notice preceding consent); IT Act SPDI Rules 2011 Rule 5',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'PRIVACY_POLICY';

-- Purpose 10: COMMUNICATION_CHANNELS -> VERIFIED_CONTRACTUAL_NECESSITY (Essential notices only)
UPDATE consent_purposes
SET
  processing_legal_basis = 'CONTRACTUAL_NECESSITY',
  legal_basis_status = 'VERIFIED_CONTRACTUAL_NECESSITY',
  withdrawal_behavior = 'CONTRACTUAL_TERMINATION_REQUIRED',
  statutory_legal_source = 'Indian Contract Act, 1872; RBI Fair Practices Code for NBFCs',
  contract_reference = 'Platform Service Agreement §8 (Essential Transactional & Security Communications; marketing excluded)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'COMMUNICATION_CHANNELS';

-- Purpose 11: MARKETING_OPT_IN -> VERIFIED_CONSENT
UPDATE consent_purposes
SET
  processing_legal_basis = 'CONSENT',
  legal_basis_status = 'VERIFIED_CONSENT',
  withdrawal_behavior = 'ALLOW_SELF_SERVICE',
  statutory_legal_source = 'DPDP Act 2023 Section 6(1) & (4); IT Act SPDI Rules 2011 Rule 5',
  contract_reference = NULL,
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'MARKETING_OPT_IN';

-- 3. Selective Erasure Audit Log (Tracking category-specific deletions)
CREATE TABLE IF NOT EXISTS selective_erasure_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id BIGINT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  request_type VARCHAR(50) NOT NULL DEFAULT 'DSAR_ERASURE',
  erasure_workflow_status VARCHAR(50) NOT NULL
    CHECK (erasure_workflow_status IN (
      'ERASURE_ELIGIBLE',
      'RETENTION_REQUIRED_BY_LAW',
      'LEGAL_HOLD',
      'PURPOSE_STILL_ACTIVE',
      'PARTIAL_ERASURE_POSSIBLE',
      'MANUAL_LEGAL_REVIEW_REQUIRED',
      'ERASURE_COMPLETED'
    )),
  erased_categories JSONB DEFAULT '[]'::jsonb,
  retained_categories JSONB DEFAULT '[]'::jsonb,
  statutory_retention_reasons JSONB DEFAULT '{}'::jsonb,
  executed_by_user_id BIGINT,
  executed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_selective_erasure_participant ON selective_erasure_audit_log(participant_id);
