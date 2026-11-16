# DPDP Erasure & PMLA Retention Correction

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Audit Milestone:** Phase 7.2.3  
**Legal Framework:** Digital Personal Data Protection Act, 2023 (DPDP Act) Sections 8(7), 12(3), 17(1)(b); Prevention of Money Laundering Act, 2002 (PMLA) Section 12; RBI Master Direction - KYC Direction, 2016 (updated 2025) Section 58  
**Audited Date:** 16 November 2026  

---

## 1. Statutory Corrections & Doctrinal Rigor

Phase 7.2.3 eliminates statutory misattributions and establishes precise legal harmonization between India's data protection statute (DPDP Act 2023) and financial record-keeping laws (PMLA 2002 and RBI KYC Master Directions).

### 1.1 Correction: DPDP Section 8(7) (Purpose Exhaustion)
- **Statutory Text:** Section 8(7) mandates that a Data Fiduciary shall erase personal data upon the Data Principal withdrawing consent or as soon as it is reasonable to assume that the specified purpose is no longer being served, whichever is earlier.
- **The Statutory Exception:** Crucially, Section 8(7) contains the statutory proviso:  
  > *"unless retention of such personal data is necessary for compliance with any law for the time being in force."*
- **Role in Platform Architecture:** Section 8(7) governs **proactive, fiduciary-initiated erasure** when a purpose expires or consent is withdrawn.

### 1.2 Correction: DPDP Section 12(3) (Statutory Right to Erasure)
- **Doctrinal Correction:** In earlier drafts, Section 12(3) was mistakenly described as a "general data-minimisation provision".
- **Statutory Truth:** Section 12(3) is the specific statutory **Right to Erasure** granted to the Data Principal:
  > *"A Data Principal shall have the right to correction, completion, updating and erasure of her personal data for the processing of which she has previously given consent, or in respect of which she has availed services, in accordance with such procedure as may be prescribed."*
  > *"...the Data Fiduciary shall erase that personal data, unless retention of the same is necessary for the specified purpose or for compliance with any law for the time being in force."*
- **Role in Platform Architecture:** Section 12(3) governs **Data Subject Access Requests (DSARs)** where a customer exercises their affirmative right to demand erasure.

### 1.3 Confirmation: Section 17(1)(b) Exemption Elimination
- In Phase 7.2.1, Section 17(1)(b) (judicial and tribunal processing exemption) was mistakenly cited as the basis for an NBFC retaining financial records.
- Phase 7.2.2 and Phase 7.2.3 uphold the complete elimination of this error: routine NBFC record retention is governed by PMLA Section 12 and RBI KYC Section 58, which qualify directly under the *"compliance with any law"* exceptions in Section 8(7) and Section 12(3).

---

## 2. The 7-State Erasure Taxonomy

To eliminate simplistic binary "delete vs retain" bugs, Phase 7.2.3 enforces a comprehensive 7-state erasure taxonomy in `src/lib/security/retention-engine.ts` and database check constraints in Migration 011:

```mermaid
flowchart TD
    Req["Erasure Request / DSAR"] --> Eval["Comprehensive Evaluation"]
    Eval --> State1["ERASURE_ELIGIBLE<br/>(No active purpose, no statutory duty)"]
    Eval --> State2["RETENTION_REQUIRED_BY_LAW<br/>(PMLA §12 / RBI KYC §58 5-year clock)"]
    Eval --> State3["LEGAL_HOLD<br/>(Active litigation / Law enforcement order)"]
    Eval --> State4["PURPOSE_STILL_ACTIVE<br/>(Active loan or open escrow balance)"]
    Eval --> State5["PARTIAL_ERASURE_POSSIBLE<br/>(Optional marketing data erodible; KYC preserved)"]
    Eval --> State6["MANUAL_LEGAL_REVIEW_REQUIRED<br/>(Complex edge case / Contested transaction)"]
    State1 --> State7["ERASURE_COMPLETED<br/>(Data purged, audit tombstone logged)"]
    State5 --> ExecPartial["Execute Selective Erasure"]
    ExecPartial --> Log["selective_erasure_audit_log"]
```

### Definitions & Operational Rules:
1. **`ERASURE_ELIGIBLE`**: Data subject has closed their account, the 5-year statutory PMLA retention period has lapsed, and no legal holds exist. Data can be fully expunged.
2. **`RETENTION_REQUIRED_BY_LAW`**: Account is closed or loan is settled, but the mandatory 5-year post-relationship retention clock under PMLA §12(1)(c) and RBI KYC §58 has not expired. Full erasure is legally prohibited.
3. **`LEGAL_HOLD`**: Formal litigation, subpoena, statutory notice, or criminal investigation notice received. Retention clock suspended indefinitely until hold release.
4. **`PURPOSE_STILL_ACTIVE`**: The customer has an active loan, outstanding investment, or positive escrow balance. The contractual and regulatory purpose is ongoing.
5. **`PARTIAL_ERASURE_POSSIBLE`**: The customer has both statutory financial records (which must be retained) and optional marketing/preference data (which can be erased immediately).
6. **`MANUAL_LEGAL_REVIEW_REQUIRED`**: Disputed identity, fraud alerts, or ambiguous regulatory circumstances requiring human compliance officer review.
7. **`ERASURE_COMPLETED`**: Personal data records have been wiped/anonymized, and a cryptographic tombstone receipt has been generated.

---

## 3. Selective Erasure & Multi-Category Partitioning

### 3.1 The Architectural Flaw Solved
Previously, if a customer requested erasure under DPDP Section 12(3), the system would evaluate the whole customer as an atomic unit and issue a flat rejection: *"Cannot delete because of PMLA Section 12"*.

While this was legally correct regarding their KYC and loan ledger, it unlawfully denied the customer their right to erase optional marketing profiles, behavioral telemetry, and promotional contact preferences which have no connection to PMLA.

### 3.2 Partitioned Category Evaluation
Phase 7.2.3 introduces multi-category evaluation in `evaluateComprehensiveCustomerErasure()`:
- **Category 1: `STATUTORY_FINANCIAL_AND_KYC`**
  - Includes: Masked Aadhaar XML, PAN verification logs, bank verification details, escrow transaction ledgers, loan contracts, and bureau audit trails.
  - Evaluation: **`RETENTION_REQUIRED_BY_LAW`** (PMLA §12 & RBI KYC §58).
  - Can be erased: **NO**.
- **Category 2: `OPTIONAL_MARKETING_AND_PREFERENCES`**
  - Includes: Newsletter opt-ins, push notification preferences, marketing communication logs, and customer preference tags.
  - Evaluation: **`ERASURE_ELIGIBLE`** (DPDP §12(3) & §6(4)).
  - Can be erased: **YES**.

### 3.3 Selective Erasure Execution Engine
When `executeSelectiveErasure()` is triggered:
1. Marketing consent records in `customer_consents` for `MARKETING_OPT_IN` are set to `WITHDRAWN`.
2. Marketing communication logs and preference payloads are wiped.
3. Statutory KYC, PAN, Bank, and Escrow records in `borrowers`, `lenders`, `loans`, and `escrow_transactions` remain untouched.
4. An immutable audit record is committed to `selective_erasure_audit_log`:
   ```sql
   INSERT INTO selective_erasure_audit_log (
     audit_id, customer_id, customer_type, erasure_workflow_status,
     categories_erased, categories_retained, statutory_retention_authority,
     dpdp_statutory_basis, executed_by
   ) VALUES (
     'audit-uuid', 'cust-uuid', 'BORROWER', 'PARTIAL_ERASURE_POSSIBLE',
     '["OPTIONAL_MARKETING_AND_PREFERENCES"]',
     '["STATUTORY_FINANCIAL_AND_KYC"]',
     'PMLA 2002 Section 12(1)(c) and RBI KYC Master Direction Section 58',
     'DPDP Act 2023 Section 12(3) Right to Erasure',
     'automated_retention_engine'
   );
   ```

---

## 4. Verification Evidence

1. **Database Schema:** Migration 011 establishes table `selective_erasure_audit_log` with verified check constraints on `erasure_workflow_status`.
2. **Implementation:** `src/lib/security/retention-engine.ts` implements both `evaluateComprehensiveCustomerErasure` and `executeSelectiveErasure`.
3. **Automated Test Validation:**
   - Tests 7, 8, 9, 10, 11, and 12 in `tests/phase7.2.3-legal-basis-erasure.test.ts` verify the 7-state taxonomy, multi-category partitioning, and selective erasure execution.
