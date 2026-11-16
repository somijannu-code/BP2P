# PMLA and DPDP Record Retention Legal Basis

**Platform:** LenDenClub Institutional Peer-to-Peer Lending Platform  
**Statutory Authorities:**
- Prevention of Money Laundering Act, 2002 (PMLA) Section 12(1)(a), (c), (e)
- Prevention of Money-Laundering (Maintenance of Records) Rules, 2005 Rule 3
- Reserve Bank of India Master Direction – Know Your Customer (KYC) Direction, 2016 (updated 2025) Section 58
- Digital Personal Data Protection Act, 2023 Sections 8(7), 12(3), and 17(1)
**Audit Milestone:** Phase 7.2.2  

---

## 1. Elimination of DPDP Section 17(1)(b)

In Phase 7.2.1, the platform's retention engine cited **DPDP Act Section 17(1)(b)** as the statutory ground for refusing DSAR erasure requests during the 5-year retention period.

An examination of the statutory text of Section 17(1)(b) reveals why this was legally inaccurate:
> *"Section 17. (1) The provisions of Chapter II, except sub-section (5) of section 8, and Chapter III and section 16 shall not apply in respect of the processing of personal data—*  
> *(b) by any court or tribunal or any other body by or under any law in India, for the performance of any judicial or quasi-judicial or regulatory or supervisory function;"*

**The Error:**
- Section 17(1)(b) applies strictly to courts, judicial bodies, tribunals, or regulatory/supervisory authorities (such as the Reserve Bank of India or the Enforcement Directorate) exercising their official functions.
- A commercial reporting entity or private Data Fiduciary (such as an NBFC-P2P platform) cannot claim Section 17(1)(b) as its general record-retention exemption against its own customers.

**The Correction:**
- All references to Section 17(1)(b) as an NBFC retention ground were completely eliminated from `src/lib/security/retention-engine.ts`, tests, and documentation.
- The platform grounds its record retention directly in **mandatory statutory commands** enacted by Parliament under PMLA Section 12 and the RBI KYC Master Directions Section 58.

---

## 2. Authentic Statutory Foundations for Record Retention

The obligation of LenDenClub (as a regulated NBFC-P2P) to maintain records to the exclusion of customer erasure requests derives from the following provisions:

```mermaid
flowchart TD
    subgraph Statutory Commands ["Statutory Retentive Mandates"]
        PMLA_A["PMLA 2002 §12(1)(a)<br/>Transaction Records Clock<br/>5 Years from Transaction Execution"]
        PMLA_CE["PMLA 2002 §12(1)(c) & (e)<br/>Identity & Relationship Clock<br/>5 Years from LATER of Cessation or Closure"]
        RBI_58["RBI KYC Directions 2025 §58<br/>Customer Identification & Address Proofs<br/>5 Years post-relationship"]
    end

    subgraph DPDP Harmonization ["DPDP Act Harmonization"]
        DPDP_87["DPDP Act §8(7)<br/>Erasure Carve-Out<br/>'unless retention is necessary for compliance with any law'"]
        DPDP_123["DPDP Act §12(3)<br/>Data Minimisation upon Expiration<br/>Erasure permitted once statutory clock expires"]
    end

    PMLA_A --> DPDP_87
    PMLA_CE --> DPDP_87
    RBI_58 --> DPDP_87
    DPDP_87 --> DPDP_123
```

### 2.1 PMLA 2002 Section 12(1)(a): Clock 1 — Transaction Records
> *"Every reporting entity shall maintain a record of all transactions... in such manner as to enable it to reconstruct individual transactions... for a period of five years from the date of transaction between a client and the reporting entity."*
- **Trigger:** Date of transaction execution.
- **Duration:** Exactly 60 calendar months (5 years).
- **Category:** `TRANSACTION_RECORDS`.

### 2.2 PMLA 2002 Section 12(1)(c) & (e) and RBI KYC §58: Clock 2 — Relationship Records
> *"Every reporting entity shall maintain record of documents evidencing identity of its clients and beneficial owners as well as account files and business correspondence for a period of five years after the business relationship between a client and the reporting entity has ended or the account has been closed, whichever is later."*
- **Trigger:** The **LATER** of Business Relationship Cessation OR Account Closure.
- **Duration:** 60 calendar months post-determining event.
- **Invariant:** If a customer maintains active loan contracts, unallocated escrow float, or an open account, the 5-year countdown **has not started**.

### 2.3 Harmonization with DPDP Act Section 8(7)
Section 8(7) of the DPDP Act, 2023 expressly provides that a Data Fiduciary must erase personal data upon purpose completion or consent withdrawal:
> *"...unless retention of personal data is necessary for compliance with any law for the time being in force."*

Because PMLA Section 12 and RBI KYC Section 58 are laws for the time being in force, the platform's retention of personal data during the active 5-year clock is fully authorized and required by law.

---

## 3. Implementation in `StatutoryRetentionEngine`

In `src/lib/security/retention-engine.ts`, `evaluateDsarDeletionRequest` enforces this exact legal mapping:

```typescript
if (params.clockEvaluation.isLegalHold) {
  return {
    isAllowed: false,
    rejectionReason: `LEGAL_HOLD_ACTIVE: Deletion strictly prohibited due to active regulatory or judicial hold: ${params.clockEvaluation.legalHoldReason}`,
    statutoryBasis: 'PMLA 2002 Section 12 & Judicial Authority',
  };
}

if (params.clockEvaluation.status === 'RETENTION_ACTIVE') {
  return {
    isAllowed: false,
    rejectionReason: `STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until ${params.clockEvaluation.retentionEndDate.slice(0, 10)}. Statutory command under PMLA 2002 Section 12(1) and RBI KYC Master Directions 2025 Section 58 (aligned with DPDP Section 8(7) statutory retention carve-out).`,
    statutoryBasis: 'PMLA 2002 Section 12(1)(a)/(c)/(e) & RBI KYC Master Directions 2025 §58',
  };
}

return {
  isAllowed: true,
  statutoryBasis: 'PMLA retention expired; erasure permitted under platform data minimisation and DPDP Section 12(3)',
};
```

**Verified Invariants:**
1. Active retention returns `isAllowed = false` and statutory basis citing PMLA §12(1) & RBI KYC §58.
2. Expired retention returns `isAllowed = true` and statutory basis citing PMLA retention expiration and DPDP §12(3).
3. Active Legal Hold unconditionally blocks erasure regardless of elapsed time.
