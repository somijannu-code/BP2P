# PMLA & RBI KYC RECORD RETENTION: DUAL-CLOCK ARCHITECTURE & LEGAL HOLDS

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 7.1 Remediation  
**Module:** `src/lib/security/retention-engine.ts`, `src/lib/security/privacy-governance.ts`, `src/db/migrations/008_regulatory_accuracy_and_compliance_remediation.sql`  
**Governing Statutes & Directions:**
1. Prevention of Money Laundering Act, 2002 (PMLA 2002), Section 12(1)(a), (c) & (e)
2. Prevention of Money-Laundering (Maintenance of Records) Rules, 2005, Rules 3, 5, 7, 8 & 10
3. RBI Master Direction – Know Your Customer (KYC) Directions, 2025 (`RBI/DOR/2025-26/361`), Section 58
**Date:** November 2026  
**Status:** **REMEDIATED & VERIFIED**

---

## 1. Statutory Obligations & The Retention Gap

Under Section 12 of the Prevention of Money Laundering Act, 2002 (PMLA), every Reporting Entity (including NBFC-P2Ps registered under Chapter III-B of the RBI Act) is legally obligated to maintain books, accounts, and records for statutory inspection by the Financial Intelligence Unit - India (FIU-IND) and enforcement agencies.

### The Prior Defect (Phase 7)
In the initial Phase 7 implementation, a simplified single retention timer was used:
- All customer records were assigned a generic 5-year expiration from the date of profile creation or verification.
- **The Critical Legal Flaw:** Under Section 12(1)(c) of PMLA and Section 58 of the RBI KYC Directions 2025, customer identification records must be preserved for 5 years **after the business relationship has ended or the account has been closed, whichever is later**.
- Applying a 5-year timer from creation meant that a long-term customer with an active 36-month loan would have their KYC records marked as "eligible for deletion" after 5 years, even while still actively transacting on the platform!

---

## 2. Remediated Architecture: The Dual-Clock Retention Engine

The remediated retention engine in `src/lib/security/retention-engine.ts` implements two strictly separated temporal clocks:

```mermaid
flowchart TD
    subgraph CLOCK1["Clock 1: Transaction Records (PMLA Sec 12(1)(a))"]
        TX_EVENT["Transaction Occurs (Disbursement, EMI, Escrow Move)"] --> TX_START["Clock Starts: T0 = Transaction Timestamp"]
        TX_START --> TX_CHECK{"T >= T0 + 5 Years (1826 Days)?"}
        TX_CHECK -->|"No"| TX_ACTIVE["Status: RETENTION_ACTIVE (Deletion Strictly Blocked)"]
        TX_CHECK -->|"Yes"| TX_HOLD{"Active Legal Hold?"}
        TX_HOLD -->|"Yes"| TX_FROZEN["Status: FROZEN_BY_LEGAL_HOLD"]
        TX_HOLD -->|"No"| TX_EXP["Status: RETENTION_EXPIRED (Eligible for Purge)"]
    end

    subgraph CLOCK2["Clock 2: Customer Identity & Account Files (PMLA Sec 12(1)(c) & RBI KYC Sec 58)"]
        CUST_ONBOARD["Customer Onboarded"] --> CUST_ACTIVE["Active Loans / Investments / Balance > 0"]
        CUST_ACTIVE --> CUST_NOT_STARTED["Clock Has NOT Started (Indefinite Active Retention)"]
        
        CUST_CLOSE["All Contracts Terminated & Account Formally Closed"] --> CUST_START["Clock Starts: T0 = Max(ClosureDate, TerminationDate)"]
        CUST_START --> CUST_CHECK{"T >= T0 + 5 Years?"}
        CUST_CHECK -->|"No"| CUST_RET_ACTIVE["Status: RETENTION_ACTIVE"]
        CUST_CHECK -->|"Yes"| CUST_HOLD{"Active Legal Hold?"}
        CUST_HOLD -->|"Yes"| CUST_FROZEN["Status: FROZEN_BY_LEGAL_HOLD"]
        CUST_HOLD -->|"No"| CUST_EXP["Status: RETENTION_EXPIRED (Archival Permitted)"]
    end
```

### 2.1 Clock 1: Transaction Records
- **Statutory Authority:** PMLA 2002 Section 12(1)(a) & PML Rules 2005 Rule 3 & 10(1).
- **Scope:** General ledger journals, subledger entries, escrow deposits, disbursement payout events, borrower EMI payments, lender distributions, fee deductions.
- **Clock Origin ($T_0$):** Exactly the transaction execution timestamp.
- **Retention Period:** 5 years (1826 calendar days) from transaction date.
- **Enforcement:** Early deletion, truncation, or obfuscation is blocked by database triggers and API constraints.

### 2.2 Clock 2: Customer Identity & Business Relationship Files
- **Statutory Authority:** PMLA 2002 Section 12(1)(c) & RBI KYC Master Directions 2025 Section 58.
- **Scope:** Customer KYC dossiers, PAN verification logs, Aadhaar DigiLocker XML hashes, beneficial ownership registers, bank penny-drop records, customer correspondence.
- **Clock Origin ($T_0$):** $\max(\text{Account Closure Date}, \text{Relationship Termination Date})$.
- **Invariance Rule:** For an active customer with outstanding loans, active investments, or unreconciled balances, **Clock 2 does not run**. The record remains permanently in `RETENTION_ACTIVE`.
- **Retention Period:** Exactly 5 years from the verified closure/termination date.

---

## 3. Legal Hold Framework

When an investigation is initiated by the Enforcement Directorate (ED), Central Bureau of Investigation (CBI), Police Authorities, FIU-IND, or a Court of Competent Jurisdiction:
1. Compliance officers can issue a **Statutory Legal Hold** on a customer ID or transaction ID.
2. The legal hold immediately halts all scheduled retention expirations, data purges, or archiving routines.
3. Even if Clock 1 or Clock 2 has exceeded 5 years, the status remains `FROZEN_BY_LEGAL_HOLD`.
4. Legal holds can only be lifted with documented reference to an official closing order or agency clearance.

---

## 4. Reconciliation with DPDP Erasure Requests (Section 17 Exemption)

When a Data Principal submits a Right to Erasure request under Section 12 of the DPDP Act 2023, the privacy service executes the following statutory precedence check:

```typescript
// Strict Legal Override Check
const transactionStatus = StatutoryRetentionEngine.evaluateTransactionRecordClock(txDate);
const identityStatus = StatutoryRetentionEngine.evaluateCustomerRelationshipClock(closureDate, hasActiveContracts);

if (hasActiveContracts || identityStatus.status === 'RETENTION_ACTIVE' || identityStatus.hasLegalHold) {
  return {
    decision: 'ERASURE_REFUSED_STATUTORY_OVERRIDE',
    legalBasis: 'PMLA 2002 Section 12(1)(c) read with DPDP Act 2023 Section 17(1)(b)',
    activeRetentionExpiresAt: identityStatus.retentionExpiresAt,
    notice: 'Personal data retention is mandated by law until statutory expiry of the 5-year post-closure period.'
  };
}
```

---

## 5. Verification & Test Evidence

The dual-clock engine is validated in `tests/phase7.1-regulatory-remediation.test.ts`:
- **Transaction Clock Active:** Verified that a 3-year-old transaction returns `RETENTION_ACTIVE` and cannot be erased.
- **Transaction Clock Expired:** Verified that a 6-year-old transaction returns `RETENTION_EXPIRED` and allows archival.
- **Customer Relationship Pre-Condition:** Verified that a customer with an active loan cannot start the retention clock (`clockStarted: false`).
- **Post-Closure Clock:** Verified that an account closed 2.5 years ago remains in `RETENTION_ACTIVE` with 2.5 years remaining.
- **Legal Hold Precedence:** Verified that placing a legal hold on an otherwise expired record immediately transitions status to `FROZEN_BY_LEGAL_HOLD` and blocks erasure.

Visual evidence captured in `docs/implementation/phase-7.1/screenshots/`:
- `09_privacy_and_retention_controls.png`: Demonstrates dual-clock audit interface, active retention countdowns, legal hold toggles, and statutory erasure refusals.
