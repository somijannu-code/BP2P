-- =============================================================================
-- Migration 012: RBI / CICRA / Income-Tax Legal Reference Corrections
-- Phase 7.2.4: Rectifies statutory references and entity-applicability status:
--   1. RBI NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370):
--      - Paragraph 23(3): Direct statutory source for prior and explicit consent to access credit information.
--      - Paragraph 37: Escrow mechanism and participant bank-account verification/identification mechanism.
--      - Paragraph 39: CIC reporting and mandatory participant consent in agreements.
--      - Paragraph 40: Anonymous marketplace listing and Paragraph 40(1)(i) identity disclosure consent.
--      - Paragraph 46: Explicit lender risk declaration (replaces previous misattribution to Paragraph 10(1)).
--   2. CICRA 2005 Section 20: Classified as Privacy Principles (not the direct RBI consent mandate).
--   3. Income-tax Act, 2025 Section 262 (commenced 1 April 2026; replaces obsolete 1961 Section 139A).
--   4. RBI NBFC KYC Directions, 2025 (RBI/DOR/2025-26/361) Paragraph 17(10):
--      - Conditional verification of PAN if obtained through issuing authority verification facility.
--   5. Entity-Applicability Taxonomy:
--      - Adds 'ENTITY_APPLICABILITY_UNVERIFIED' to legal_basis_status.
--      - Distinguishes Licensed NBFC-P2P, Software Operator, Escrow Trustee, and CIC roles.
--   6. Versioned Historical Registry:
--      - Creates consent_purpose_legal_basis_history to preserve full audit lineage.
-- =============================================================================

-- 1. Expand legal_basis_status check constraint to include ENTITY_APPLICABILITY_UNVERIFIED
ALTER TABLE consent_purposes
  DROP CONSTRAINT IF EXISTS consent_purposes_legal_basis_status_check;

ALTER TABLE consent_purposes
  ADD CONSTRAINT consent_purposes_legal_basis_status_check
    CHECK (legal_basis_status IN (
      'VERIFIED_LEGAL_OBLIGATION',
      'VERIFIED_CONTRACTUAL_NECESSITY',
      'VERIFIED_CONSENT',
      'INTERNAL_POLICY',
      'NOT_CURRENTLY_ACTIVE',
      'LEGAL_REVIEW_REQUIRED',
      'ENTITY_APPLICABILITY_UNVERIFIED'
    ));

-- 2. Add entity applicability and activity tracking columns to consent_purposes
ALTER TABLE consent_purposes
  ADD COLUMN IF NOT EXISTS responsible_entity_type VARCHAR(100) DEFAULT 'PROPOSED_NBFC_P2P',
  ADD COLUMN IF NOT EXISTS regulatory_status VARCHAR(50) DEFAULT 'SANDBOX_PROVISIONAL',
  ADD COLUMN IF NOT EXISTS applicable_activity_level TEXT;

-- 3. Create historical legal-basis versioning table to preserve audit lineage
CREATE TABLE IF NOT EXISTS consent_purpose_legal_basis_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose_code VARCHAR(50) NOT NULL REFERENCES consent_purposes(purpose_code),
  version_number INT NOT NULL,
  previous_legal_basis VARCHAR(50),
  corrected_legal_basis VARCHAR(50) NOT NULL,
  previous_legal_basis_status VARCHAR(50),
  corrected_legal_basis_status VARCHAR(50) NOT NULL,
  previous_statutory_source TEXT,
  corrected_statutory_source TEXT NOT NULL,
  responsible_entity_type VARCHAR(100) NOT NULL,
  correction_rationale TEXT NOT NULL,
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consent_history_purpose ON consent_purpose_legal_basis_history(purpose_code);

-- 4. Record historical snapshot of Phase 7.2.3 values before applying Phase 7.2.4 corrections
INSERT INTO consent_purpose_legal_basis_history (
  purpose_code, version_number, previous_legal_basis, corrected_legal_basis,
  previous_legal_basis_status, corrected_legal_basis_status,
  previous_statutory_source, corrected_statutory_source,
  responsible_entity_type, correction_rationale
)
SELECT
  purpose_code,
  1,
  processing_legal_basis,
  processing_legal_basis,
  legal_basis_status,
  legal_basis_status,
  statutory_legal_source,
  statutory_legal_source,
  COALESCE(responsible_entity_type, 'PROPOSED_NBFC_P2P'),
  'Baseline legal basis snapshot recorded under Phase 7.2.3 audit.'
FROM consent_purposes
WHERE purpose_code IN (
  'KYC_PROCESSING', 'PAN_VERIFICATION', 'BANK_VERIFICATION', 'BUREAU_INQUIRY',
  'CREDIT_REPORTING', 'MARKETPLACE_ANONYMOUS_LISTING', 'LENDER_MODEL_A_DECLARATION',
  'TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'COMMUNICATION_CHANNELS', 'MARKETING_OPT_IN'
);

-- 5. Apply targeted legal reference corrections across all 11 purposes

-- Purpose 1: KYC_PROCESSING
UPDATE consent_purposes
SET
  statutory_legal_source = 'PMLA 2002 Section 12(1)(c)/(e), PML Rules 2005 Rule 9; RBI Master Direction - KYC Directions, 2025 (RBI/DOR/2025-26/361) Sections 15, 16, 58; RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 23(1) (Participant Due Diligence)',
  responsible_entity_type = 'LICENSED_NBFC_P2P',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Participant Due Diligence, Customer Identification Procedure (CIP), CDD, sanctions screening; statutory obligation applies to Licensed NBFC-P2P (unlicensed software operator status is ENTITY_APPLICABILITY_UNVERIFIED pending CoR)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'KYC_PROCESSING';

-- Purpose 2: PAN_VERIFICATION (Income-tax Act, 2025 Section 262 & RBI KYC 2025 Para 17(10))
UPDATE consent_purposes
SET
  statutory_legal_source = 'Income-tax Act, 2025 Section 262 (commenced 1 April 2026; PAN quotation); RBI Master Direction - KYC Directions, 2025 (RBI/DOR/2025-26/361) Paragraph 17(10) (conditional verification if PAN is obtained through issuing authority facility)',
  responsible_entity_type = 'LICENSED_NBFC_P2P',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Conditional verification of PAN if submitted; format validation distinguished from issuing-authority verification; does not establish universal customer collection obligation',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'PAN_VERIFICATION';

-- Purpose 3: BANK_VERIFICATION (RBI NBFC-P2P Directions 2025 Paragraph 37)
UPDATE consent_purposes
SET
  statutory_legal_source = 'RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 37 (Escrow transfer mechanism and participant bank-account verification/identification with applicable safeguards)',
  responsible_entity_type = 'SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Participant bank account identification/verification for escrow routing; suitable mechanism selection (penny drop is platform-selected method, not universal statutory mandate)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'BANK_VERIFICATION';

-- Purpose 4: BUREAU_INQUIRY (RBI NBFC-P2P Directions 2025 Paragraph 23(3))
UPDATE consent_purposes
SET
  statutory_legal_source = 'RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 23(3) (Prior and explicit participant consent to access credit information); CICRA 2005 Section 20 (Privacy Principles)',
  responsible_entity_type = 'LICENSED_NBFC_P2P',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Credit information report retrieval from CICs (CIBIL/Experian/Equifax/CRIF); statutorily conditioned upon prior explicit consent under RBI Para 23(3)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'BUREAU_INQUIRY';

-- Purpose 5: CREDIT_REPORTING (RBI NBFC-P2P Directions 2025 Paragraph 39)
UPDATE consent_purposes
SET
  statutory_legal_source = 'CICRA 2005 Section 15(1) & (2); RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 39 (CIC Reporting and mandatory agreement consent); RBI Master Direction - Credit Information Reporting Directions, 2025',
  contract_reference = 'Loan Agreement §12 (CIC Reporting Clause pursuant to RBI NBFC-P2P Directions Paragraph 39 / 2025 Directions)',
  responsible_entity_type = 'LICENSED_NBFC_P2P',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Monthly submission and updating of borrower credit performance and delinquency to all four CICs with agreement consent clause',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'CREDIT_REPORTING';

-- Purpose 6: MARKETPLACE_ANONYMOUS_LISTING (RBI NBFC-P2P Directions 2025 Paragraph 40)
UPDATE consent_purposes
SET
  statutory_legal_source = 'RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 40 (Participant Disclosures on Platform; anonymous risk profiling)',
  contract_reference = 'Borrower Marketplace Listing Terms §4 (Non-identifying loan requirement publication on Model A marketplace)',
  responsible_entity_type = 'SOFTWARE_OPERATOR',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Publishing non-identifying loan parameters (amount, interest, tenure, risk grade) on manual marketplace (distinct from Paragraph 40(1)(i) borrower identity disclosure to lenders)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'MARKETPLACE_ANONYMOUS_LISTING';

-- Purpose 7: LENDER_MODEL_A_DECLARATION (RBI NBFC-P2P Directions 2025 Paragraph 46)
UPDATE consent_purposes
SET
  statutory_legal_source = 'RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 46 (Explicit Lender Risk Declaration: understanding unsecured risks, lack of return guarantee, risk of total loss)',
  contract_reference = 'Lender Risk Acknowledgement & Platform Participation Agreement',
  responsible_entity_type = 'LICENSED_NBFC_P2P',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Recording affirmative statutory risk declaration prior to lending participation (distinct from Model A selection workflow)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'LENDER_MODEL_A_DECLARATION';

-- Purpose 8: TERMS_OF_SERVICE
UPDATE consent_purposes
SET
  statutory_legal_source = 'Indian Contract Act, 1872 Section 10 & Section 37',
  contract_reference = 'Platform Master Terms of Service §3 (Objectively necessary core service performance)',
  responsible_entity_type = 'SOFTWARE_OPERATOR',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Operating authenticated user account, session management, and core service delivery',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'TERMS_OF_SERVICE';

-- Purpose 9: PRIVACY_POLICY
UPDATE consent_purposes
SET
  statutory_legal_source = 'DPDP Act 2023 Section 5 (Notice preceding consent); IT Act SPDI Rules 2011 Rule 5',
  responsible_entity_type = 'SOFTWARE_OPERATOR',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Proof of statutory privacy notice delivery; internal compliance record (does not constitute processing consent)',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'PRIVACY_POLICY';

-- Purpose 10: COMMUNICATION_CHANNELS
UPDATE consent_purposes
SET
  statutory_legal_source = 'Indian Contract Act, 1872; RBI Fair Practices Code for NBFCs',
  contract_reference = 'Platform Service Agreement §8 (Essential Transactional & Security Communications; servicing alerts; marketing strictly excluded)',
  responsible_entity_type = 'SOFTWARE_OPERATOR',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Essential servicing notices, 2FA OTPs, KFS disclosures, payment reminders, and statutory default notices',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'COMMUNICATION_CHANNELS';

-- Purpose 11: MARKETING_OPT_IN
UPDATE consent_purposes
SET
  statutory_legal_source = 'DPDP Act 2023 Section 6(1) & (4); IT Act SPDI Rules 2011 Rule 5',
  responsible_entity_type = 'SOFTWARE_OPERATOR',
  regulatory_status = 'SANDBOX_PROVISIONAL',
  applicable_activity_level = 'Optional promotional communications; unbundled, freely given, and independently withdrawable',
  audited_at = CURRENT_TIMESTAMP
WHERE purpose_code = 'MARKETING_OPT_IN';

-- 6. Insert Purpose 12: BORROWER_IDENTITY_DISCLOSURE (RBI NBFC-P2P Directions 2025 Paragraph 40(1)(i))
INSERT INTO consent_purposes (
  purpose_code, title, description, is_mandatory, applicable_party,
  version, processing_legal_basis, legal_basis_status, withdrawal_behavior,
  statutory_legal_source, contract_reference, responsible_entity_type,
  regulatory_status, applicable_activity_level, is_active
) VALUES (
  'BORROWER_IDENTITY_DISCLOSURE',
  'Borrower Personal Identity Disclosure to Committed Lenders',
  'Disclosure of borrower personal identity (name, contact details) to committed lenders upon loan funding pursuant to RBI NBFC-P2P Directions 2025 Paragraph 40(1)(i).',
  false,
  'BORROWER',
  'v1.0',
  'CONSENT',
  'VERIFIED_CONSENT',
  'ALLOW_SELF_SERVICE',
  'RBI Master Direction - NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 40(1)(i) (Disclosure of borrower personal identity to lenders with borrower consent on record)',
  'Borrower Marketplace Participation Agreement §6',
  'LICENSED_NBFC_P2P',
  'SANDBOX_PROVISIONAL',
  'Release of borrower identity to lenders who have fully subscribed to loan slice; strictly distinct from anonymous listing',
  true
) ON CONFLICT (purpose_code) DO UPDATE SET
  statutory_legal_source = EXCLUDED.statutory_legal_source,
  legal_basis_status = EXCLUDED.legal_basis_status,
  responsible_entity_type = EXCLUDED.responsible_entity_type,
  regulatory_status = EXCLUDED.regulatory_status,
  applicable_activity_level = EXCLUDED.applicable_activity_level;

-- 7. Insert Purpose 13: THIRD_PARTY_DATA_ENRICHMENT (Demonstration of ENTITY_APPLICABILITY_UNVERIFIED)
INSERT INTO consent_purposes (
  purpose_code, title, description, is_mandatory, applicable_party,
  version, processing_legal_basis, legal_basis_status, withdrawal_behavior,
  statutory_legal_source, contract_reference, responsible_entity_type,
  regulatory_status, applicable_activity_level, is_active
) VALUES (
  'THIRD_PARTY_DATA_ENRICHMENT',
  'Third-Party Behavioral & Alternative Data Enrichment',
  'Commercial enrichment of applicant data via third-party telemetry providers without established NBFC-P2P statutory ground.',
  false,
  'ALL',
  'v1.0',
  'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW',
  'ENTITY_APPLICABILITY_UNVERIFIED',
  'ALLOW_SELF_SERVICE',
  'No statutory basis established; entity applicability unverified for unlicensed software operator',
  NULL,
  'UNLICENSED_SOFTWARE_OPERATOR',
  'GATED_BY_COR',
  'Alternative data enrichment from third-party data brokers; live execution permanently blocked',
  false
) ON CONFLICT (purpose_code) DO UPDATE SET
  legal_basis_status = EXCLUDED.legal_basis_status,
  responsible_entity_type = EXCLUDED.responsible_entity_type,
  regulatory_status = EXCLUDED.regulatory_status;

-- 8. Record corrected values in historical registry
INSERT INTO consent_purpose_legal_basis_history (
  purpose_code, version_number, previous_legal_basis, corrected_legal_basis,
  previous_legal_basis_status, corrected_legal_basis_status,
  previous_statutory_source, corrected_statutory_source,
  responsible_entity_type, correction_rationale
)
VALUES
  ('BUREAU_INQUIRY', 2, 'CONSENT', 'CONSENT', 'VERIFIED_CONSENT', 'VERIFIED_CONSENT',
   'CICRA 2005 §20(1)', 'RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 23(3); CICRA 2005 Section 20 (Privacy Principles)',
   'LICENSED_NBFC_P2P', 'Corrected to cite RBI Paragraph 23(3) as direct statutory consent mandate; classified CICRA §20 as privacy principles.'),

  ('LENDER_MODEL_A_DECLARATION', 2, 'LEGAL_OBLIGATION', 'LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION',
   'RBI NBFC-P2P Master Directions 2017/2025 Paragraph 10(1) & Paragraph 17', 'RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 46',
   'LICENSED_NBFC_P2P', 'Corrected to cite RBI Paragraph 46 as statutory lender risk declaration; eliminated Paragraph 10(1) and distinguished from Model A workflow.'),

  ('BANK_VERIFICATION', 2, 'LEGAL_OBLIGATION', 'LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION',
   'RBI NBFC-P2P Master Directions 2017/2025 Paragraph 18', 'RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 37',
   'SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE', 'Corrected to cite RBI Paragraph 37 escrow/verification mechanism; clarified penny-drop is platform method not universal statutory mandate.'),

  ('PAN_VERIFICATION', 2, 'LEGAL_OBLIGATION', 'LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION',
   'Income Tax Act 1961 Section 139A & Rule 114B', 'Income-tax Act, 2025 Section 262 & RBI NBFC KYC Directions 2025 Paragraph 17(10)',
   'LICENSED_NBFC_P2P', 'Replaced obsolete 1961 Act with Income-tax Act, 2025 Section 262; established that RBI KYC Para 17(10) is conditional if PAN is obtained.'),

  ('CREDIT_REPORTING', 2, 'LEGAL_OBLIGATION', 'LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION', 'VERIFIED_LEGAL_OBLIGATION',
   'CICRA 2005 Section 15(1) & (2); RBI NBFC-P2P Master Directions Paragraph 39', 'CICRA 2005 §15; RBI NBFC-P2P Directions 2025 Paragraph 39 & Credit Information Reporting Directions, 2025',
   'LICENSED_NBFC_P2P', 'Incorporated Credit Information Reporting Directions 2025; clarified agreement consent requirement under Paragraph 39.'),

  ('MARKETPLACE_ANONYMOUS_LISTING', 2, 'CONTRACTUAL_NECESSITY', 'CONTRACTUAL_NECESSITY', 'VERIFIED_CONTRACTUAL_NECESSITY', 'VERIFIED_CONTRACTUAL_NECESSITY',
   'RBI NBFC-P2P Master Directions Paragraph 40', 'RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 40',
   'SOFTWARE_OPERATOR', 'Distinguished anonymous listing from Paragraph 40(1)(i) borrower personal identity disclosure to lenders.'),

  ('BORROWER_IDENTITY_DISCLOSURE', 1, NULL, 'CONSENT', NULL, 'VERIFIED_CONSENT',
   NULL, 'RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 40(1)(i)',
   'LICENSED_NBFC_P2P', 'Separated borrower personal identity disclosure to lenders as explicit consent under Paragraph 40(1)(i).'),

  ('THIRD_PARTY_DATA_ENRICHMENT', 1, NULL, 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW', NULL, 'ENTITY_APPLICABILITY_UNVERIFIED',
   NULL, 'No statutory basis established; entity applicability unverified for unlicensed software operator',
   'UNLICENSED_SOFTWARE_OPERATOR', 'Demonstrates ENTITY_APPLICABILITY_UNVERIFIED for unlicensed platform operator without CoR; live execution blocked.');
