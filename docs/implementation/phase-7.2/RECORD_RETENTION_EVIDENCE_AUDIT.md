# PMLA & RBI KYC RECORD RETENTION AUDIT: DUAL-CLOCK ARCHITECTURE, LEAP-YEAR BOUNDARIES & LEGAL HOLDS

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.2 Independent Regulatory Accuracy Audit  
**Module:** `src/lib/security/retention-engine.ts`, `src/lib/security/privacy-governance.ts`  
**Governing Statutes & Statutory Directions:**
1. Prevention of Money Laundering Act, 2002 (PMLA 2002), Section 12(1)(a), (c) & (e)
2. Prevention of Money-Laundering (Maintenance of Records) Rules, 2005, Rules 3, 5, 7, 8 & 10
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Section 58
4. Digital Personal Data Protection Act, 2023, Section 17(1)(b) (Exemptions)
**Date:** November 2026  
**Status:** **AUTHORITATIVE AUDIT REPORT**

---

## 1. Statutory Grounding: The Two Distinct PMLA Clocks

Under Section 12 of the Prevention of Money Laundering Act, 2002 (PMLA), every Reporting Entity is obligated to maintain books, accounts, and records for inspection by the Financial Intelligence Unit - India (FIU-IND) and enforcement authorities.

Applying a single generic retention clock (e.g., 5 years from creation) represents a severe compliance defect. The law mandates **two strictly decoupled temporal clocks**:

```mermaid
flowchart TD
    subgraph CLOCK1["Clock 1: Transaction Records (PMLA Sec 12(1)(a) & PML Rule 3)"]
        TX["Transaction Execution Event (T0)"] --> T_COUNT["5-Year Countdown: T0 + 60 Months (1826 Days)"]
        T_COUNT --> T_EXP{"Has 5 Years Elapsed?"}
        T_EXP -->|"No"| T_ACTIVE["Status: RETENTION_ACTIVE (Purge Prohibited)"]
        T_EXP -->|"Yes"| T_HOLD{"Active Legal Hold?"}
        T_HOLD -->|"Yes"| T_FROZEN["Status: LEGAL_HOLD (Purge Prohibited)"]
        T_HOLD -->|"No"| T_ELIG["Status: RETENTION_EXPIRED (Eligible for Archival/Purge)"]
    end

    subgraph CLOCK2["Clock 2: Customer Identity & Account Files (PMLA Sec 12(1)(c) & RBI KYC Sec 58)"]
        CUST["Customer Transacting on Platform"] --> ACTIVE_CHECK{"Active Loans, Balances, or Allocations?"}
        ACTIVE_CHECK -->|"Yes"| NOT_STARTED["Clock Has NOT Started (Indefinite Retention)"]
        ACTIVE_CHECK -->|"No: Formal Account Closure & Termination"| C_START["Clock Starts: Max(AccountClosedAt, TerminatedAt)"]
        C_START --> C_COUNT["5-Year Countdown: T0 + 60 Months"]
        C_COUNT --> C_EXP{"Has 5 Years Elapsed Post-Termination?"}
        C_EXP -->|"No"| C_ACTIVE["Status: RETENTION_ACTIVE"]
        C_EXP -->|"Yes"| C_HOLD{"Active Legal Hold?"}
        C_HOLD -->|"Yes"| C_FROZEN["Status: LEGAL_HOLD"]
        C_HOLD -->|"No"| C_ELIG["Status: RETENTION_EXPIRED (Archival Permitted)"]
    end
```

### 1.1 Clock 1: Transaction Records (Section 12(1)(a))
- **Statutory Authority:** PMLA Section 12(1)(a) read with Rule 3 and Rule 10(1) of the PML Rules, 2005.
- **Scope:** General ledger entries, subledger transactions, borrower EMI repayments, lender disbursements, escrow transfers, and penalty charges.
- **Trigger Event:** The exact timestamp when the financial transaction was executed between the participant and the entity.
- **Statutory Retention Duration:** Exactly **5 years (60 months / 1826 calendar days)** from the transaction date.

### 1.2 Clock 2: Customer Identity & Account Files (Section 12(1)(c) & RBI KYC §58)
- **Statutory Authority:** PMLA Section 12(1)(c) and Section 58 of the RBI Master Direction – KYC Directions, 2025 (`RBI/DOR/2025-26/361`).
- **Scope:** Customer identification documents (PAN, DigiLocker XML hashes, address proofs), customer profiles, beneficial ownership records, account opening forms, and business correspondence.
- **Trigger Event:** $\max(\text{Account Formal Closure Date}, \text{Business Relationship Termination Date})$.
- **The Core Invariance Principle:** For any customer who maintains an active loan, outstanding investment balance, or active contract, **Clock 2 does not run**. The record remains permanently in `RETENTION_ACTIVE`.
- **Duration Post-Closure:** Exactly **5 years** from the later of closure or termination.

---

## 2. Calendar Mathematics, Leap-Year & Boundary Testing

A robust financial retention engine must handle edge cases in calendar mathematics, particularly leap years and timezone boundaries.

### 2.1 The Leap-Year Boundary Problem:
If a transaction occurs on **29 February 2024** (a leap year), adding 5 years results in year 2029, which is **not** a leap year (common year):
- Naive string replacement (`2024-02-29` $\rightarrow$ `2029-02-29`) generates an invalid date that crashes database drivers or date parsers.
- In JavaScript `Date`, `new Date('2024-02-29T12:00:00Z').setUTCFullYear(2029)` cleanly resolves to `2029-03-01T12:00:00Z` without crashing.
- In `src/lib/security/retention-engine.ts`:
  ```typescript
  public static calculateRetentionEndDate(startDate: Date, months: number = 60): Date {
    const end = new Date(startDate.getTime());
    end.setUTCFullYear(end.getUTCFullYear() + Math.floor(months / 12));
    const remMonths = months % 12;
    if (remMonths > 0) {
      end.setUTCMonth(end.getUTCMonth() + remMonths);
    }
    return end;
  }
  ```
- **Tested Guarantee:** Test 8.3 in `tests/phase7.2-evidence-verification.test.ts` asserts that `2024-02-29` + 60 months produces a valid Date object in year 2029.

---

## 3. Statutory Legal Holds & DPDP Erasure Reconciliation

### 3.1 Legal Hold Overrides:
When a customer or transaction is subject to an investigation by law enforcement (Enforcement Directorate, CBI, Police, FIU-IND) or a judicial court order:
1. Compliance officers place an immutable **Statutory Legal Hold**.
2. The hold freezes the retention status into `LEGAL_HOLD`.
3. Even if Clock 1 or Clock 2 has exceeded 5 years, `isEligibleForErasure` evaluates to `false`.
4. Automated data purging or archiving routines are blocked by database triggers and API constraints.

### 3.2 Reconciliation with DPDP Erasure Requests (Section 17 Exemption):
When a Data Principal exercises their Right to Erasure under Section 12 of the DPDP Act 2023:
1. `PrivacyGovernanceService.evaluateErasureRequest(participantId)` checks active loans, active investments, and statutory retention clocks.
2. If the customer has an active contract or Clock 2 is `RETENTION_ACTIVE`, erasure is refused:
   > *"PMLA Section 12(1) Statutory Retention: Identity and financial records must be retained for 5 years after account closure. Permissible erasure after: [Date]."*
3. This refusal is legally grounded under **Section 17(1)(b) of the DPDP Act, 2023**, which exempts data processing necessary for compliance with any law.

---

## 4. Verification & Automated Test Evidence

Verified in `tests/phase7.2-evidence-verification.test.ts` (Section 8):
- **Clock 1 (Active at Year 3):** Verified that a 3-year-old transaction returns `RETENTION_ACTIVE` with `isEligibleForErasure: false`.
- **Clock 1 (Expired at Year 6):** Verified that a 6-year-old transaction returns `RETENTION_EXPIRED` with `isEligibleForErasure: true`.
- **Clock 2 (Active Relationship):** Verified that an active customer returns `RETENTION_ACTIVE` and cannot be erased.
- **Leap-Year Math:** Verified that 29 Feb 2024 resolves to a valid date in 2029 without arithmetic exception.
- **Legal Hold Freezing:** Verified that an active legal hold on an expired transaction immediately transitions status to `LEGAL_HOLD` and strictly blocks erasure.
