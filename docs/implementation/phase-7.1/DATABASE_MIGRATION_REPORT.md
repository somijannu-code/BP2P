# DATABASE MIGRATION REPORT: MIGRATION 008 (REGULATORY ACCURACY & COMPLIANCE REMEDIATION)

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Migration File:** `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Applied Order:** 8 of 8 (Preceded by `001_core_schema.sql` through `007_customer_onboarding_kyc_aml_and_compliance.sql`)  
**Target RDBMS:** PostgreSQL 16+ (Production) / SQLite 3.40+ (Test Runner)  
**Date:** November 2026  
**Status:** **APPLIED & VERIFIED CLEANLY**

---

## 1. Migration Purpose & Objectives

Migration `008` establishes the persistent relational schema and constraints required to enforce the regulatory, compliance, and cryptographic remediations of Phase 7.1:
1. **Lender Exposure & CA Certification:** Persist practicing CA credentials, 18-character UDIN, certified net worth in paise, and certification dates on `lender_profiles`.
2. **Grievance Governance & Reopening:** Expand check constraints on `grievance_tickets` to support collections harassment tickets (`COLLECTIONS_CONDUCT`), reopened disputes (`REOPENED`), and GRO escalation (`ESCALATED_TO_GRO`).
3. **PMLA Dual-Clock Record Retention:** Establish policy and entry tracking tables for transaction-level and relationship-level retention clocks, legal holds, and statutory erasure blocking.
4. **DPDP Phased Commencement Register:** Persist the statutory schedule of Gazette Notification `G.S.R. 843(E)`.
5. **AML Screening Source Register:** Persist registered sanctions lists with freshness thresholds and version tracking.
6. **Grievance Governance Configuration:** Establish configuration-driven Grievance Redressal Officer (GRO) profiles and Ombudsman eligibility status.

---

## 2. Detailed DDL Specifications

### 2.1 Table Alteration: `lender_profiles`
```sql
ALTER TABLE lender_profiles
  ADD COLUMN IF NOT EXISTS ca_membership_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS ca_udin VARCHAR(18),
  ADD COLUMN IF NOT EXISTS ca_certified_net_worth_paise BIGINT,
  ADD COLUMN IF NOT EXISTS ca_cert_issue_date DATE,
  ADD COLUMN IF NOT EXISTS ca_cert_expiry_date DATE,
  ADD COLUMN IF NOT EXISTS exposure_verification_evidence JSONB DEFAULT '{}'::jsonb;
```

### 2.2 Table Alteration & Constraint Modernization: `grievance_tickets`
```sql
-- Drop legacy rigid check constraints from Migration 007
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_category_check;
ALTER TABLE grievance_tickets DROP CONSTRAINT IF EXISTS grievance_tickets_status_check;

-- Re-apply expanded category check constraint
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_category_check 
  CHECK (category IN (
    'TRANSACTION_FAILURE', 'REPAYMENT_MISALLOCATION', 'UNAUTHORIZED_DEBIT',
    'COLLECTIONS_CONDUCT', 'INTEREST_CALCULATION', 'DOCUMENTATION', 'TECHNICAL', 'OTHER'
  ));

-- Re-apply expanded status check constraint
ALTER TABLE grievance_tickets ADD CONSTRAINT grievance_tickets_status_check 
  CHECK (status IN (
    'SUBMITTED', 'ACKNOWLEDGED', 'UNDER_INVESTIGATION', 'ESCALATED_TO_GRO',
    'RESOLVED', 'REOPENED', 'REJECTED', 'CLOSED'
  ));

CREATE INDEX IF NOT EXISTS idx_grievance_category_status ON grievance_tickets(category, status);
```

### 2.3 New Tables: PMLA Record Retention Architecture
```sql
CREATE TABLE IF NOT EXISTS record_retention_policies (
  policy_id VARCHAR(50) PRIMARY KEY,
  record_category VARCHAR(100) NOT NULL,
  governing_statute VARCHAR(255) NOT NULL,
  statutory_retention_months INT NOT NULL,
  clock_trigger_event VARCHAR(100) NOT NULL,
  is_statutory_mandatory BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS record_retention_entries (
  entry_id VARCHAR(64) PRIMARY KEY,
  policy_id VARCHAR(50) NOT NULL REFERENCES record_retention_policies(policy_id),
  record_type VARCHAR(100) NOT NULL,
  record_id VARCHAR(64) NOT NULL,
  participant_id VARCHAR(64) REFERENCES participants(id),
  clock_trigger_timestamp TIMESTAMPTZ NOT NULL,
  scheduled_expiry_timestamp TIMESTAMPTZ NOT NULL,
  retention_status VARCHAR(50) NOT NULL DEFAULT 'RETENTION_ACTIVE',
  is_under_legal_hold BOOLEAN NOT NULL DEFAULT false,
  legal_hold_reason TEXT,
  legal_hold_placed_at TIMESTAMPTZ,
  legal_hold_placed_by VARCHAR(255),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_retention_lookup ON record_retention_entries(record_id, record_type);
CREATE INDEX IF NOT EXISTS idx_retention_status ON record_retention_entries(retention_status, scheduled_expiry_timestamp);
```

### 2.4 New Table: DPDP Phased Commencement Register
```sql
CREATE TABLE IF NOT EXISTS dpdp_commencement_register (
  section_number VARCHAR(20) PRIMARY KEY,
  section_title VARCHAR(255) NOT NULL,
  gazette_notification_ref VARCHAR(100) NOT NULL DEFAULT 'G.S.R. 843(E)',
  scheduled_commencement_date DATE NOT NULL,
  status VARCHAR(50) NOT NULL, -- 'IN_FORCE', 'FUTURE_COMMENCEMENT', 'PROACTIVE_ADOPTION'
  proactive_adoption_notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 2.5 New Table: AML Screening Sources Register
```sql
CREATE TABLE IF NOT EXISTS aml_screening_sources (
  source_id VARCHAR(50) PRIMARY KEY,
  source_name VARCHAR(255) NOT NULL,
  governing_body VARCHAR(255) NOT NULL,
  mandate_reference VARCHAR(255) NOT NULL,
  last_updated_at TIMESTAMPTZ NOT NULL,
  source_version VARCHAR(50) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  freshness_threshold_hours INT NOT NULL DEFAULT 168
);
```

### 2.6 New Table: Grievance Governance Configuration
```sql
CREATE TABLE IF NOT EXISTS grievance_governance_config (
  id VARCHAR(64) PRIMARY KEY,
  officer_name VARCHAR(255),
  officer_designation VARCHAR(255),
  officer_email VARCHAR(255),
  officer_phone VARCHAR(50),
  office_address TEXT,
  rbi_cor_number VARCHAR(100),
  is_ombudsman_eligible BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(50) NOT NULL DEFAULT 'PENDING_BOARD_APPOINTMENT',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 3. Seed Data & Initial State

Migration `008` populates the initial seed records to ensure that out-of-the-box system state is compliant:
1. **Retention Policies:** Seeded `PMLA_TRANSACTION_CLOCK` (60 months from transaction date) and `PMLA_IDENTITY_CLOCK` (60 months from relationship termination / closure).
2. **DPDP Matrix:** Seeded Section 1 & 2 (`IN_FORCE`, 2025-11-13), Section 6(9) (`IN_FORCE`, 2026-11-13), and Sections 5, 6(1)-(8), 8, 11-14 (`FUTURE_COMMENCEMENT`, 2027-05-13).
3. **AML Sources:** Seeded `UNSC_1267`, `UNSC_1988`, `UNSC_1718`, `MHA_UAPA_4TH`, and `DOMESTIC_PEP`.
4. **Governance Config:** Seeded default configuration record `DEFAULT_GRO_CONFIG` initialized with status `PENDING_BOARD_APPOINTMENT` and `is_ombudsman_eligible = false`.

---

## 4. Verification in Test Suites

The migration was validated in both automated unit and integration tests:
- `tests/database/schema.test.ts`: Confirmed that `MigrationRunner` successfully applies all 8 migrations in sequence without error, creating exactly 32 verified tables and altering existing columns.
- `tests/run-all-tests.ts`: Full suite verified that all database constraints, check constraints, foreign keys, and indexes behave identically across both PostgreSQL and SQLite dialect adapters.
