# Database & API Remediation Report

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.3  
**Components Modified:** Database Migration 011, Consent Management Subsystem, Retention & Erasure Subsystem, Compliance Administrative UI  
**Audited Date:** 16 November 2026  

---

## 1. Database Architecture Remediation (Migration 011)

Migration file: `src/db/migrations/011_consent_legal_basis_and_erasure_accuracy.sql`

### 1.1 Enhancements to `consent_purposes` Table
To enforce rigorous legal governance over personal data processing, the `consent_purposes` schema was upgraded:

1. **Strict Legal Basis Check Constraint:**
   ```sql
   CHECK (processing_legal_basis IN (
     'LEGAL_OBLIGATION',
     'CONTRACTUAL_NECESSITY',
     'CONSENT',
     'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW'
   ))
   ```
2. **Audited Legal Basis Status Column:**
   ```sql
   ALTER TABLE consent_purposes ADD COLUMN legal_basis_status TEXT NOT NULL DEFAULT 'INTERNAL_POLICY'
   CHECK (legal_basis_status IN (
     'VERIFIED_LEGAL_OBLIGATION',
     'VERIFIED_CONTRACTUAL_NECESSITY',
     'VERIFIED_CONSENT',
     'INTERNAL_POLICY',
     'NOT_CURRENTLY_ACTIVE',
     'LEGAL_REVIEW_REQUIRED'
   ));
   ```
3. **Statutory and Contractual Provenance Columns:**
   ```sql
   ALTER TABLE consent_purposes ADD COLUMN statutory_legal_source TEXT;
   ALTER TABLE consent_purposes ADD COLUMN contract_reference TEXT;
   ALTER TABLE consent_purposes ADD COLUMN audited_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
   ```

### 1.2 Audited Purpose Seeding
All 11 purpose records were updated with their audited classifications and exact citations:
- `KYC_PROCESSING`: `LEGAL_OBLIGATION` / `VERIFIED_LEGAL_OBLIGATION` (PMLA 2002 §12; PML Rules Rule 9; RBI KYC Master Directions §§15, 16, 58).
- `PAN_VERIFICATION`: `LEGAL_OBLIGATION` / `VERIFIED_LEGAL_OBLIGATION` (Income Tax Act §139A & Rule 114B; PML Rules Rule 9(4); RBI KYC Master Directions §16(a)).
- `BANK_VERIFICATION`: `LEGAL_OBLIGATION` / `VERIFIED_LEGAL_OBLIGATION` (RBI NBFC-P2P Master Directions Para 18 Escrow Account Mechanism; PML Rules Rule 9).
- `BUREAU_INQUIRY`: `CONSENT` / `VERIFIED_CONSENT` (CICRA 2005 §20(1); RBI NBFC-P2P Directions Para 15(1)(ii)).
- `CREDIT_REPORTING`: `LEGAL_OBLIGATION` / `VERIFIED_LEGAL_OBLIGATION` (CICRA 2005 §15(1) & (2); RBI NBFC-P2P Directions Para 39).
- `MARKETPLACE_ANONYMOUS_LISTING`: `CONTRACTUAL_NECESSITY` / `VERIFIED_CONTRACTUAL_NECESSITY` (Indian Contract Act 1872; Platform Agreement; RBI NBFC-P2P Directions Para 40).
- `LENDER_MODEL_A_DECLARATION`: `LEGAL_OBLIGATION` / `VERIFIED_LEGAL_OBLIGATION` (RBI NBFC-P2P Directions Para 10(1) & Para 17).
- `TERMS_OF_SERVICE`: `CONTRACTUAL_NECESSITY` / `VERIFIED_CONTRACTUAL_NECESSITY` (Indian Contract Act 1872 §§10, 37; Platform Terms §3).
- `PRIVACY_POLICY`: `OTHER_LAWFUL_BASIS_REQUIRES_REVIEW` / `INTERNAL_POLICY` (DPDP Act 2023 §5 Notice Delivery Duty; IT Act SPDI Rules Rule 5).
- `COMMUNICATION_CHANNELS`: `CONTRACTUAL_NECESSITY` / `VERIFIED_CONTRACTUAL_NECESSITY` (Indian Contract Act 1872; RBI Fair Practices Code).
- `MARKETING_OPT_IN`: `CONSENT` / `VERIFIED_CONSENT` (DPDP Act 2023 §6(1) & (4); IT Act SPDI Rules Rule 5).

### 1.3 New Table: `selective_erasure_audit_log`
To record and prove multi-category selective erasure transactions:
```sql
CREATE TABLE IF NOT EXISTS selective_erasure_audit_log (
  audit_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  customer_type TEXT NOT NULL CHECK (customer_type IN ('BORROWER', 'LENDER')),
  erasure_workflow_status TEXT NOT NULL CHECK (erasure_workflow_status IN (
    'ERASURE_ELIGIBLE',
    'RETENTION_REQUIRED_BY_LAW',
    'LEGAL_HOLD',
    'PURPOSE_STILL_ACTIVE',
    'PARTIAL_ERASURE_POSSIBLE',
    'MANUAL_LEGAL_REVIEW_REQUIRED',
    'ERASURE_COMPLETED'
  )),
  categories_erased JSON NOT NULL DEFAULT '[]',
  categories_retained JSON NOT NULL DEFAULT '[]',
  statutory_retention_authority TEXT,
  dpdp_statutory_basis TEXT NOT NULL,
  executed_by TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

---

## 2. API & Application Layer Remediation

### 2.1 Consent Subsystem (`src/lib/consent/manager.ts`)
- **Type Definitions:**
  ```typescript
  export type ProcessingLegalBasis =
    | 'LEGAL_OBLIGATION'
    | 'CONTRACTUAL_NECESSITY'
    | 'CONSENT'
    | 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW';

  export type LegalBasisStatus =
    | 'VERIFIED_LEGAL_OBLIGATION'
    | 'VERIFIED_CONTRACTUAL_NECESSITY'
    | 'VERIFIED_CONSENT'
    | 'INTERNAL_POLICY'
    | 'NOT_CURRENTLY_ACTIVE'
    | 'LEGAL_REVIEW_REQUIRED';
  ```
- **Consent Retrieval (`getApplicablePurposes`):**
  Maps and returns `processingLegalBasis`, `legalBasisStatus`, `statutoryLegalSource`, `contractReference`, and `auditedAt`.
- **Granular Withdrawal Defense (`withdrawConsent`):**
  - Statutory Obligations (`VERIFIED_LEGAL_OBLIGATION`): Rejects withdrawal citing specific governing statutes (PMLA §12, Income Tax §139A, CICRA §15, RBI P2P Directions).
  - Notice Delivery (`INTERNAL_POLICY`): Rejects withdrawal with explanation that notice receipt under DPDP §5 is an evidentiary record of compliance.
  - Contractual Necessity (`VERIFIED_CONTRACTUAL_NECESSITY`): Rejects unilateral withdrawal for essential servicing/marketplace listing while accounts or loans are active, pointing to the formal account closure or loan cancellation workflow.
  - Discretionary Consents (`VERIFIED_CONSENT`): Permits immediate withdrawal with zero core service penalty.

### 2.2 Retention & Erasure Subsystem (`src/lib/security/retention-engine.ts`)
- **7-State Workflow Status:**
  ```typescript
  export type ErasureWorkflowStatus =
    | 'ERASURE_ELIGIBLE'
    | 'RETENTION_REQUIRED_BY_LAW'
    | 'LEGAL_HOLD'
    | 'PURPOSE_STILL_ACTIVE'
    | 'PARTIAL_ERASURE_POSSIBLE'
    | 'MANUAL_LEGAL_REVIEW_REQUIRED'
    | 'ERASURE_COMPLETED';
  ```
- **Comprehensive Evaluation (`evaluateComprehensiveCustomerErasure`):**
  Partitions customer records into `STATUTORY_FINANCIAL_AND_KYC` and `OPTIONAL_MARKETING_AND_PREFERENCES`, evaluating each category against its governing legal regime.
- **Selective Erasure Execution (`executeSelectiveErasure`):**
  Purges eligible marketing data and consent records while preserving PMLA statutory records, inserting an immutable audit entry into `selective_erasure_audit_log`.
- **Doctrinal Correction in DSARs (`evaluateDsarDeletionRequest`):**
  Accurately identifies DPDP Act Section 12(3) as the Data Principal's statutory Right to Erasure (and exceptions for compliance with law), completely removing any false reference to "data minimisation".

### 2.3 Administrative UI (`src/components/admin/ComplianceAmlWorkspace.tsx`)
- Added **Section 5: Purpose Legal-Basis Governance & Selective Erasure**:
  - Displays a live audited registry of all 11 purposes with their legal basis, verified status, and statutory sources.
  - Details the 7-state erasure taxonomy and the multi-category partitioning model.
  - Exposes an interactive simulation widget for evaluating customer erasure and inspecting selective erasure audit trails.

---

## 3. Verification & Compliance Checklist

- [x] Schema Migration 011 executed cleanly without data loss.
- [x] All 11 purposes audited and populated with statutory/contractual citations.
- [x] Check constraints verified for legal basis and 7-state erasure workflow statuses.
- [x] TypeScript contracts updated and fully type-checked with zero errors (`tsc --noEmit`).
- [x] Next.js production build compiled cleanly (`npm run build`).
- [x] All 30 test suites passing (895 assertions) in `tests/run-all-tests.ts`.
