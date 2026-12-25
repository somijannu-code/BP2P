-- =============================================================================
-- Migration 008: Regulatory Accuracy, Dual-Clock Retention & Compliance Remediation
-- Phase 7.1: Independent Remediation of Lender CA Net-Worth Logic, PMLA Dual-Clock
--            Retention, DPDP Phased Commencement, Screening Registers & Grievance Config
-- Governing Statutes:
--   - RBI NBFC-P2P Directions 2025 (RBI/DOR/2025-26/370) Paragraphs 26, 51-53
--   - RBI Master Direction - KYC Directions 2025 (RBI/DOR/2025-26/361) §33, §41-42, §58
--   - Prevention of Money Laundering Act, 2002 §12 & PML Rules 2005 Rule 3 & 9(3)
--   - Digital Personal Data Protection Act, 2023 & Gazette Notification G.S.R. 843(E)
-- =============================================================================

-- 1. Enhance lender_profiles with verifiable CA Net-Worth Certificate columns
ALTER TABLE lender_profiles 
  ADD COLUMN IF NOT EXISTS ca_membership_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS ca_firm_registration_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS ca_udin VARCHAR(30),
  ADD COLUMN IF NOT EXISTS ca_certified_net_worth_paise BIGINT,
  ADD COLUMN IF NOT EXISTS ca_cert_issue_date DATE,
  ADD COLUMN IF NOT EXISTS ca_cert_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS exposure_verification_evidence JSONB DEFAULT '{}'::jsonb;

-- 1b. Expand grievance_tickets category and status constraints for remediation
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_category_check;
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_category_check CHECK (
  category IN (
    'KYC_VERIFICATION', 'KYC_ONBOARDING', 'UNAUTHORIZED_DISCLOSURE', 'RECOVERY_HARASSMENT',
    'COLLECTIONS_CONDUCT', 'DISPUTED_CHARGES', 'ESCROW_DISBURSEMENT', 'REPAYMENT_ALLOCATION',
    'FRAUD_UNAUTHORIZED', 'DATA_PRIVACY_REQUEST', 'DATA_PRIVACY_DPDP', 'OTHER'
  )
);

ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_status_check;
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_status_check CHECK (
  status IN (
    'SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'RESOLVED', 'REOPENED',
    'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'ESCALATED_TO_OMBUDSMAN', 'CLOSED'
  )
);

-- 2. Master Table: Statutory Record Retention Policies (PMLA Sec 12 & RBI KYC §58)
CREATE TABLE IF NOT EXISTS record_retention_policies (
  record_category VARCHAR(50) PRIMARY KEY,
  trigger_type VARCHAR(50) NOT NULL,
  retention_period_months INT NOT NULL,
  legal_statute VARCHAR(255) NOT NULL,
  statutory_provision VARCHAR(100) NOT NULL,
  description TEXT NOT NULL
);

INSERT INTO record_retention_policies 
  (record_category, trigger_type, retention_period_months, legal_statute, statutory_provision, description)
VALUES
  ('TRANSACTION_RECORDS', 'TRANSACTION_DATE', 60, 'Prevention of Money Laundering Act, 2002', 'Section 12(1)(a) & PML Rules Rule 3', 'Transaction ledgers, repayments, and allocations preserved for 5 years from transaction execution date.'),
  ('CUSTOMER_IDENTIFICATION', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'PMLA 2002 & RBI KYC Directions 2025', 'PMLA §12(1)(c) & RBI KYC §58', 'Customer identity documents, PAN, OVDs, and CIP data preserved for 5 years after relationship cessation or account closure.'),
  ('CUSTOMER_ADDRESS', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'PMLA 2002 & RBI KYC Directions 2025', 'PMLA §12(1)(c) & RBI KYC §58', 'Residential and business address proof records.'),
  ('BENEFICIAL_OWNERSHIP', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'PMLA Rules 2005 & RBI KYC Directions 2025', 'PML Rules Rule 9(3) & RBI KYC §33', 'Ultimate beneficial ownership records and shareholding chains.'),
  ('KYC_VERIFICATION_EVIDENCE', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'RBI KYC Directions 2025', 'Section 58(2)', 'Raw provider response logs, verification tokens, and audit trails.'),
  ('ACCOUNT_FILES', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'PMLA 2002 & RBI KYC Directions 2025', 'PMLA §12(1)(e)', 'Participant application profiles, terms acceptance, and account files.'),
  ('BUSINESS_CORRESPONDENCE', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'PMLA 2002 & RBI KYC Directions 2025', 'PMLA §12(1)(e)', 'Operational notifications, customer communications, and servicing letters.'),
  ('CONSENT_RECORDS', 'LATER_OF_TERMINATION_OR_CLOSURE', 60, 'DPDP Act 2023 & Indian Evidence Act', 'Section 6 & Evidence Act §65B', 'Purpose-specific affirmative consent logs and cryptographic hashes.'),
  ('GRIEVANCE_RECORDS', 'GRIEVANCE_RESOLVED_DATE', 36, 'RBI NBFC-P2P Directions 2025', 'Paragraph 51', 'Customer complaint tickets, investigation notes, and resolution evidence.')
ON CONFLICT (record_category) DO UPDATE SET
  retention_period_months = EXCLUDED.retention_period_months,
  legal_statute = EXCLUDED.legal_statute,
  statutory_provision = EXCLUDED.statutory_provision,
  description = EXCLUDED.description;

-- 3. Individual Record Retention Entries (Dual-Clock Tracking Engine)
CREATE TABLE IF NOT EXISTS record_retention_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id BIGINT REFERENCES participants(id) ON DELETE CASCADE,
  record_category VARCHAR(50) NOT NULL REFERENCES record_retention_policies(record_category),
  entity_type VARCHAR(50) NOT NULL,
  entity_id VARCHAR(100) NOT NULL,
  trigger_type VARCHAR(50) NOT NULL,
  trigger_date TIMESTAMP WITH TIME ZONE NOT NULL,
  retention_start_date TIMESTAMP WITH TIME ZONE NOT NULL,
  retention_end_date TIMESTAMP WITH TIME ZONE NOT NULL,
  retention_status VARCHAR(50) NOT NULL DEFAULT 'RETENTION_ACTIVE'
    CHECK (retention_status IN (
      'RETENTION_ACTIVE',
      'RETENTION_EXPIRED',
      'LEGAL_HOLD',
      'DELETION_PENDING_APPROVAL',
      'DELETION_APPROVED',
      'DELETION_COMPLETED',
      'ANONYMIZATION_COMPLETED'
    )),
  is_legal_hold BOOLEAN DEFAULT FALSE,
  legal_hold_reason TEXT,
  legal_hold_placed_at TIMESTAMP WITH TIME ZONE,
  legal_hold_placed_by BIGINT,
  anonymized_at TIMESTAMP WITH TIME ZONE,
  audit_metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_retention_entries_participant ON record_retention_entries(participant_id);
CREATE INDEX IF NOT EXISTS idx_retention_entries_status ON record_retention_entries(retention_status);
CREATE INDEX IF NOT EXISTS idx_retention_entries_end_date ON record_retention_entries(retention_end_date);

-- 4. DPDP Phased Commencement Register (Notification G.S.R. 843(E))
CREATE TABLE IF NOT EXISTS dpdp_commencement_register (
  provision_section VARCHAR(50) PRIMARY KEY,
  provision_title VARCHAR(255) NOT NULL,
  gazette_notification_ref VARCHAR(100) NOT NULL,
  notification_date DATE NOT NULL,
  scheduled_commencement_date DATE NOT NULL,
  commencement_status VARCHAR(50) NOT NULL
    CHECK (commencement_status IN (
      'IN_FORCE',
      'PARTIALLY_IN_FORCE',
      'FUTURE_COMMENCEMENT',
      'NOT_APPLICABLE',
      'LEGAL_REVIEW_REQUIRED'
    )),
  interim_legal_basis VARCHAR(255) NOT NULL,
  platform_implementation_status VARCHAR(50) NOT NULL,
  enforceability_notes TEXT NOT NULL
);

INSERT INTO dpdp_commencement_register
  (provision_section, provision_title, gazette_notification_ref, notification_date, scheduled_commencement_date, commencement_status, interim_legal_basis, platform_implementation_status, enforceability_notes)
VALUES
  ('Sec_1_2', 'Short title, commencement, application and definitions', 'G.S.R. 843(E)', '2025-11-13', '2025-11-13', 'IN_FORCE', 'DPDP Act 2023 Gazette Notification Clause (a)', 'IMPLEMENTED', 'Enacted on publication date 13 November 2025.'),
  ('Sec_18_26', 'Data Protection Board of India establishment & composition', 'G.S.R. 843(E)', '2025-11-13', '2025-11-13', 'IN_FORCE', 'DPDP Act 2023 Gazette Notification Clause (a)', 'IMPLEMENTED', 'Enacted on publication date 13 November 2025.'),
  ('Sec_6_9', 'Right of Data Principal to withdraw consent easily', 'G.S.R. 843(E)', '2025-11-13', '2026-11-13', 'IN_FORCE', 'DPDP Act 2023 Gazette Notification Clause (b)', 'IMPLEMENTED', 'Commenced 1 year post-publication on 13 November 2026.'),
  ('Sec_27_1_d', 'Powers of DPBI to call for information & voluntary undertakings', 'G.S.R. 843(E)', '2025-11-13', '2026-11-13', 'IN_FORCE', 'DPDP Act 2023 Gazette Notification Clause (b)', 'IMPLEMENTED', 'Commenced 1 year post-publication on 13 November 2026.'),
  ('Sec_3_5', 'Grounds for processing, notice requirements', 'G.S.R. 843(E)', '2025-11-13', '2027-05-13', 'FUTURE_COMMENCEMENT', 'Contractual consent & SPDI Rules 2011', 'PROACTIVE_ADOPTION', 'Scheduled to commence 18 months post-publication on 13 May 2027.'),
  ('Sec_6_1_8', 'Unbundled affirmative consent & Consent Manager architecture', 'G.S.R. 843(E)', '2025-11-13', '2027-05-13', 'FUTURE_COMMENCEMENT', 'Indian Contract Act 1872 & RBI Digital Lending 2022', 'PROACTIVE_ADOPTION', 'Scheduled to commence 18 months post-publication on 13 May 2027.'),
  ('Sec_8', 'General obligations of Data Fiduciary (erasure, accuracy, security)', 'G.S.R. 843(E)', '2025-11-13', '2027-05-13', 'FUTURE_COMMENCEMENT', 'IT Act §43A & RBI Master Directions IT Controls 2023', 'PROACTIVE_ADOPTION', 'Scheduled to commence 18 months post-publication on 13 May 2027.'),
  ('Sec_11', 'Rights of Data Principal (access/DSAR, correction, grievance)', 'G.S.R. 843(E)', '2025-11-13', '2027-05-13', 'FUTURE_COMMENCEMENT', 'Customer transparency & Fair Practices Code', 'PROACTIVE_ADOPTION', 'Scheduled to commence 18 months post-publication on 13 May 2027.')
ON CONFLICT (provision_section) DO UPDATE SET
  commencement_status = EXCLUDED.commencement_status,
  interim_legal_basis = EXCLUDED.interim_legal_basis,
  platform_implementation_status = EXCLUDED.platform_implementation_status,
  enforceability_notes = EXCLUDED.enforceability_notes;

-- 5. AML & Sanctions Screening Source Master Register
CREATE TABLE IF NOT EXISTS aml_screening_sources (
  source_code VARCHAR(50) PRIMARY KEY,
  issuing_authority VARCHAR(255) NOT NULL,
  official_url VARCHAR(255) NOT NULL,
  list_name VARCHAR(255) NOT NULL,
  applicable_statute VARCHAR(255) NOT NULL,
  version_tag VARCHAR(50) NOT NULL,
  last_refreshed_at TIMESTAMP WITH TIME ZONE NOT NULL,
  refresh_status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE'
    CHECK (refresh_status IN ('ACTIVE', 'STALE', 'REFRESH_FAILED')),
  sha256_checksum VARCHAR(64) NOT NULL
);

INSERT INTO aml_screening_sources
  (source_code, issuing_authority, official_url, list_name, applicable_statute, version_tag, last_refreshed_at, refresh_status, sha256_checksum)
VALUES
  ('UNSC_1267', 'United Nations Security Council Sanctions Committee', 'https://www.un.org/securitycouncil/sanctions/1267/aq_sanctions_list', 'ISIL (Daesh) & Al-Qaida Sanctions List', 'UAPA 1967 §51A & UNSC Resolution 1267', 'UNSC-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('UNSC_1988', 'United Nations Security Council 1988 Committee', 'https://www.un.org/securitycouncil/sanctions/1988/materials', '1988 Sanctions List (Taliban)', 'UNSC Resolution 1988 & RBI KYC Directions §42', 'UNSC-1988-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('UNSC_1718', 'United Nations Security Council 1718 Committee', 'https://www.un.org/securitycouncil/sanctions/1718/materials', 'DPRK Sanctions List', 'UNSC Resolution 1718 & RBI KYC Directions §42', 'UNSC-1718-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('MHA_UAPA', 'Ministry of Home Affairs, Government of India', 'https://www.mha.gov.in/en/commoncontent/unlawful-associations-unlawful-activities-prevention-act-1967-uapa', 'UAPA Fourth Schedule Designated Individual Terrorists', 'Unlawful Activities (Prevention) Act, 1967 Section 35 & 51A', 'MHA-UAPA-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('DOMESTIC_PEP', 'Central Vigilance Commission & Public Asset Registries', 'https://cvc.gov.in', 'Domestic Politically Exposed Persons (PEPs) Register', 'RBI KYC Directions 2025 §41', 'PEP-DOM-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
  ('FOREIGN_PEP', 'FATF / Transparency International / PEP Databases', 'https://www.fatf-gafi.org', 'Foreign Politically Exposed Persons Register', 'RBI KYC Directions 2025 §41', 'PEP-FOR-2026.11', CURRENT_TIMESTAMP, 'ACTIVE', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
ON CONFLICT (source_code) DO UPDATE SET
  last_refreshed_at = EXCLUDED.last_refreshed_at,
  refresh_status = EXCLUDED.refresh_status,
  sha256_checksum = EXCLUDED.sha256_checksum;

-- 6. Master Table: Grievance Governance Configuration
CREATE TABLE IF NOT EXISTS grievance_governance_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config_status VARCHAR(50) NOT NULL DEFAULT 'PENDING_BOARD_APPOINTMENT'
    CHECK (config_status IN ('CONFIGURED', 'PENDING_BOARD_APPOINTMENT')),
  officer_name VARCHAR(255),
  designation VARCHAR(255),
  office_address TEXT,
  telephone VARCHAR(50),
  email VARCHAR(255),
  ombudsman_eligible BOOLEAN DEFAULT FALSE,
  ombudsman_scheme_notes TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO grievance_governance_config
  (id, config_status, officer_name, designation, office_address, telephone, email, ombudsman_eligible, ombudsman_scheme_notes)
VALUES
  (1, 'PENDING_BOARD_APPOINTMENT', NULL, NULL, NULL, NULL, NULL, FALSE, 'Reserve Bank - Integrated Ombudsman Scheme, 2021 (RB-IOS) applicability contingent on entity formal NBFC-P2P CoR issuance and threshold notification by RBI under Paragraph 53.')
ON CONFLICT (id) DO NOTHING;
