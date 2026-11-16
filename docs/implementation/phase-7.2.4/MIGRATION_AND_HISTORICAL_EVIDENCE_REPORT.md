# Migration 012 & Historical Legal-Basis Evidence Report

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Milestone:** Phase 7.2.4  
**Migration Artifact:** `src/db/migrations/012_rbi_cicra_incometax_legal_reference_corrections.sql`  
**Execution Environment:** Embedded PGlite (PostgreSQL 16) & Production PostgreSQL Parity  
**Date:** 16 November 2026  

---

## 1. Executive Summary & Forward-Only Migration Philosophy

In institutional financial engineering, schema alterations and regulatory reclassifications must follow strict forward-only, non-destructive database principles:
1. **Never Rewrite Historical Fact:** Historical consent events, audit logs, and transaction ledgers executed under prior phases must **never** be retroactively updated or overwritten as though modern legal bases existed at the time of execution.
2. **Forward-Only Schema Progression:** Migration 012 is strictly additive and forward-only, preserving all tables and columns established in Migrations 001 through 011.
3. **Explicit Versioning & Audit Lineage:** Legal-basis changes are formally tracked in a dedicated audit lineage table: `consent_purpose_legal_basis_history`.
4. **Zero Customer Data Loss:** No customer records, KYC files, consent timestamps, or transaction rows were altered or expunged during this migration.

---

## 2. Granular Schema Upgrades in Migration 012

### 2.1 Expansion of `legal_basis_status` Check Constraint
The constraint on `consent_purposes` was expanded to incorporate `ENTITY_APPLICABILITY_UNVERIFIED`:
```sql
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
```

### 2.2 Addition of Entity Responsibility & Activity Columns
Three new governance columns were added to `consent_purposes`:
- `responsible_entity_type VARCHAR(100) DEFAULT 'PROPOSED_NBFC_P2P'`: Tracks the institutional persona (e.g. `LICENSED_NBFC_P2P`, `SOFTWARE_OPERATOR`, `SOFTWARE_OPERATOR_AND_ESCROW_TRUSTEE`).
- `regulatory_status VARCHAR(50) DEFAULT 'SANDBOX_PROVISIONAL'`: Tracks regulatory execution gate status (e.g. `SANDBOX_PROVISIONAL`, `GATED_BY_COR`).
- `applicable_activity_level TEXT`: Records the granular, deconstructed operational activity.

### 2.3 Creation of `consent_purpose_legal_basis_history`
An immutable, versioned historical registry table was established to capture every transition of statutory or contractual grounding:
```sql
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
```

---

## 3. Historical Baseline & Versioned Audit Snapshot

Migration 012 executes a two-phase audit capture:
1. **Phase 1: Baseline Preservation (Version 1):** Captures the exact state of all 11 purposes as recorded under Phase 7.2.3 before any modifications are applied.
2. **Phase 2: Corrective Progression (Version 2):** Inserts explicit progression records logging the precise statutory citation upgrade, responsible entity allocation, and legal rationale.

### Snapshot of Audit Lineage Recorded in Database:

| Purpose Code | Version | Previous Statutory Source | Corrected Statutory Source | Rationale Recorded in Audit Log |
|---|---|---|---|---|
| `BUREAU_INQUIRY` | 2 | `CICRA 2005 §20(1)` | `RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 23(3); CICRA 2005 Section 20 (Privacy Principles)` | Corrected to cite RBI Paragraph 23(3) as direct statutory consent mandate; classified CICRA §20 as privacy principles. |
| `LENDER_MODEL_A_DECLARATION` | 2 | `RBI NBFC-P2P Master Directions 2017/2025 Paragraph 10(1) & Paragraph 17` | `RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 46` | Corrected to cite RBI Paragraph 46 as statutory lender risk declaration; eliminated Paragraph 10(1) and distinguished from Model A workflow. |
| `BANK_VERIFICATION` | 2 | `RBI NBFC-P2P Master Directions 2017/2025 Paragraph 18` | `RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 37` | Corrected to cite RBI Paragraph 37 escrow/verification mechanism; clarified penny-drop is platform method, not universal statutory mandate. |
| `PAN_VERIFICATION` | 2 | `Income Tax Act 1961 Section 139A & Rule 114B` | `Income-tax Act, 2025 Section 262 & RBI NBFC KYC Directions 2025 Paragraph 17(10)` | Replaced obsolete 1961 Act with Income-tax Act, 2025 Section 262; established that RBI KYC Para 17(10) is conditional if PAN is obtained. |
| `CREDIT_REPORTING` | 2 | `CICRA 2005 Section 15(1) & (2); RBI NBFC-P2P Master Directions Paragraph 39` | `CICRA 2005 §15; RBI NBFC-P2P Directions 2025 Paragraph 39 & Credit Information Reporting Directions, 2025` | Incorporated Credit Information Reporting Directions 2025; clarified agreement consent requirement under Paragraph 39. |
| `MARKETPLACE_ANONYMOUS_LISTING` | 2 | `RBI NBFC-P2P Master Directions Paragraph 40` | `RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 40` | Distinguished anonymous listing from Paragraph 40(1)(i) borrower personal identity disclosure to lenders. |
| `BORROWER_IDENTITY_DISCLOSURE` | 1 | *New Purpose* | `RBI Master Direction - NBFC-P2P Directions, 2025 Paragraph 40(1)(i)` | Separated borrower personal identity disclosure to lenders as explicit consent under Paragraph 40(1)(i). |
| `THIRD_PARTY_DATA_ENRICHMENT` | 1 | *New Purpose* | `No statutory basis established; entity applicability unverified for unlicensed software operator` | Demonstrates ENTITY_APPLICABILITY_UNVERIFIED for unlicensed platform operator without CoR; live execution blocked. |

---

## 4. Execution Integrity & Verification Evidence

1. **Migration Runner Automated Execution:**
   - Evaluated via `MigrationRunner` across clean embedded PostgreSQL database in `tests/database/schema.test.ts`.
   - Verified that all 12 migration files execute in sequential order with verified checksum validation.
2. **Automated Test Validation:**
   - Test 19 in `tests/phase7.2.4-regulatory-reference-corrections.test.ts` validates that `consent_purpose_legal_basis_history` contains the complete audit lineage.
3. **Execution Gate Enforcement:**
   - Confirms that unverified purposes (`THIRD_PARTY_DATA_ENRICHMENT` with `ENTITY_APPLICABILITY_UNVERIFIED`) permanently fail closed when invoked in `assertPurposeExecutionAllowed()`.
