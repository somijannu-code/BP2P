-- =============================================================================
-- Migration 010: DPDP Act Section 6 Legal Correction & Consent Purpose Classification
-- Phase 7.2.2: Corrects statutory mapping under Gazette Notification G.S.R. 843(E)
-- Invariants:
--   1. Section 6(9) is Consent Manager registration (commenced 13 Nov 2026 under Clause (b)).
--   2. Sections 6(4), 6(5), and 6(6) (consent withdrawal, consequences, cessation)
--      are scheduled for 13 May 2027 under Clause (c) (FUTURE_COMMENCEMENT).
--   3. Consent purposes must distinguish PROCESSING_REQUIRED_BY_LAW from CONSENT_BASED processing.
--   4. Statutory KYC collection under PMLA §12 & RBI KYC Directions is NOT an "irrevocable consent".
-- =============================================================================

-- 1. Correct dpdp_commencement_register for Section 6(9) and Section 6(4)-(6)
UPDATE dpdp_commencement_register
SET
  provision_title = 'Registration of Consent Managers with Data Protection Board under Section 6(9)',
  interim_legal_basis = 'DPDP Act 2023 Gazette Notification G.S.R. 843(E) Clause (b)',
  enforceability_notes = 'In force since 13 November 2026. Mandates registration and technical/operational conditions for Consent Managers with the Board under Section 6(9).'
WHERE provision_section = 'Sec_6_9';

-- Insert or update explicit provision for Section 6(4)-(6) (Consent Withdrawal Framework)
INSERT INTO dpdp_commencement_register (
  provision_section,
  provision_title,
  gazette_notification_ref,
  notification_date,
  scheduled_commencement_date,
  commencement_status,
  interim_legal_basis,
  platform_implementation_status,
  enforceability_notes
) VALUES (
  'Sec_6_4_6',
  'Data Principal right to withdraw consent (Sec 6(4)), consequences (Sec 6(5)), and cessation of processing (Sec 6(6))',
  'G.S.R. 843(E) Clause (c)',
  '2025-11-13',
  '2027-05-13',
  'FUTURE_COMMENCEMENT',
  'Internal Privacy Control & Proactive Implementation (IT Act SPDI Rules 2011)',
  'PROACTIVE_ADOPTION',
  'Scheduled to commence 18 months post-publication on 13 May 2027 under Clause (c). Operates proactively on the platform as an internal privacy control.'
)
ON CONFLICT (provision_section) DO UPDATE SET
  provision_title = EXCLUDED.provision_title,
  gazette_notification_ref = EXCLUDED.gazette_notification_ref,
  scheduled_commencement_date = EXCLUDED.scheduled_commencement_date,
  commencement_status = EXCLUDED.commencement_status,
  interim_legal_basis = EXCLUDED.interim_legal_basis,
  platform_implementation_status = EXCLUDED.platform_implementation_status,
  enforceability_notes = EXCLUDED.enforceability_notes;

-- 2. Enhance consent_purposes with explicit legal processing basis and withdrawal behavior
ALTER TABLE consent_purposes
  ADD COLUMN IF NOT EXISTS processing_legal_basis VARCHAR(50) DEFAULT 'CONSENT_BASED'
    CHECK (processing_legal_basis IN ('CONSENT_BASED', 'PROCESSING_REQUIRED_BY_LAW', 'CONTRACTUAL_NECESSITY')),
  ADD COLUMN IF NOT EXISTS withdrawal_behavior VARCHAR(50) DEFAULT 'ALLOW_SELF_SERVICE'
    CHECK (withdrawal_behavior IN ('ALLOW_SELF_SERVICE', 'PROCESSING_REQUIRED_BY_LAW', 'CONTRACTUAL_TERMINATION_REQUIRED'));

-- 3. Populate authentic legal bases across all consent purposes
UPDATE consent_purposes
SET processing_legal_basis = 'PROCESSING_REQUIRED_BY_LAW',
    withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW'
WHERE purpose_code IN ('KYC_PROCESSING', 'PAN_VERIFICATION', 'BANK_VERIFICATION');

UPDATE consent_purposes
SET processing_legal_basis = 'PROCESSING_REQUIRED_BY_LAW',
    withdrawal_behavior = 'PROCESSING_REQUIRED_BY_LAW'
WHERE purpose_code IN ('BUREAU_INQUIRY', 'CREDIT_REPORTING', 'MARKETPLACE_ANONYMOUS_LISTING', 'LENDER_MODEL_A_DECLARATION');

UPDATE consent_purposes
SET processing_legal_basis = 'CONTRACTUAL_NECESSITY',
    withdrawal_behavior = 'CONTRACTUAL_TERMINATION_REQUIRED'
WHERE purpose_code IN ('TERMS_OF_SERVICE', 'PRIVACY_POLICY', 'COMMUNICATION_CHANNELS');

UPDATE consent_purposes
SET processing_legal_basis = 'CONSENT_BASED',
    withdrawal_behavior = 'ALLOW_SELF_SERVICE'
WHERE purpose_code IN ('MARKETING_OPT_IN');
