# Domain B — PMLA Identity-Record Retention Dual Clock Verification Report

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Audit Stage:** Phase 7.2.1 Adversarial Verification Checkpoint  
**Governing Statutes:** Prevention of Money Laundering Act, 2002 (PMLA) Section 12(1)(a), (c), (e); PML Rules 2005 Rule 3; RBI Master Direction - KYC Directions 2025 Section 58; Digital Personal Data Protection Act, 2023 Section 12 & 17(1)(b)  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Test Suite Reference:** `tests/phase7.2.1-independent-verification.test.ts` (Domain B, Assertions B.1 to B.9)

---

## 1. Statutory Grounding: The Dual Retention Clocks

Under Indian anti-money laundering law and RBI banking regulations, reporting entities are subject to two legally distinct statutory retention clocks:

```mermaid
flowchart TD
    subgraph PmlaDualClocks["PMLA 2002 Statutory Dual Clocks"]
        subgraph Clock1["Clock 1: Financial Transaction Records"]
            C1_Trigger["Trigger: Date of Transaction Execution<br/>(PMLA §12(1)(a) & PML Rules Rule 3)"]
            C1_Duration["Duration: Exactly 5 Years (60 Months)<br/>from date of transaction"]
            C1_Scope["Scope: Journal lines, repayments, bank escrow transfers"]
        end

        subgraph Clock2["Clock 2: Customer Identity & CIP Records"]
            C2_Trigger["Trigger: The LATER of Account Closure<br/>OR Business Relationship Cessation<br/>(PMLA §12(1)(c) & RBI KYC §58)"]
            C2_Duration["Duration: At least 5 Years (60 Months)<br/>post the LATER event"]
            C2_Scope["Scope: PAN, Aadhaar masked digests, OVDs, CIP proofs"]
        end
    end

    subgraph LegalHoldOverride["Statutory Override & Legal Hold Freeze"]
        LH["Active Legal Hold / Court Order / Enforcement Directive<br/>(PMLA §12 & DPDP Act §17(1)(b))"]
        DSAR["Data Principal Deletion Request (DPDP §12)"]
    end

    C1_Trigger --> C1_Duration --> PurgeCheck1{"Retention Expired?"}
    C2_Trigger --> C2_Duration --> PurgeCheck2{"Retention Expired?"}
    PurgeCheck1 -->|No| BlockPurge1["Purge Blocked"]
    PurgeCheck2 -->|No| BlockPurge2["Purge Blocked"]
    PurgeCheck1 & PurgeCheck2 -->|Yes, but LH Active| LH --> BlockPurge3["Purge Blocked Indefinitely"]
    DSAR --> Subordination["Subordinated to PMLA Retention<br/>(Refused with Statutory Citation)"]
```

1. **Clock 1 — Transaction Records (PMLA Section 12(1)(a)):**
   - *Statutory Rule:* Every reporting entity shall maintain a record of all transactions for a period of **five years from the date of transaction between a client and the reporting entity**.
   - *Trigger Date:* Transaction timestamp.
   - *End Date:* Exactly 60 calendar months post-transaction.

2. **Clock 2 — Customer Identity & Relationship Records (PMLA Section 12(1)(c) & (e) & RBI KYC Section 58):**
   - *Statutory Rule:* Records of identity, account files, and business correspondence shall be maintained for a period of **five years after the business relationship between a client and a reporting entity has ended or the account has been closed, whichever is later**.
   - *Determining Event:* The later of account closure or business relationship termination.
   - *Active Relationship Invariant:* While loans, investments, servicing accounts, or participant profiles remain open, the 5-year clock **has not commenced**; retention is indefinite.

---

## 2. Adversarial Test Matrix & Boundary Calculations

The table below documents the ten adversarial scenarios evaluated in `tests/phase7.2.1-independent-verification.test.ts`:

| Test # | Adversarial Scenario / Boundary Condition | Input Parameters Evaluated | Determining Event Resolved | Computed Retention Expiry Date | Observed System Outcome | Verification Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **B.1** | Account closes before relationship termination | `accountClosedAt: 2025-01-01`, `relationshipTerminatedAt: 2025-06-01` | `RELATIONSHIP_TERMINATION` (the later date) | `2030-06-01` | Clock triggers on `2025-06-01`, ignoring earlier account closure date | `VERIFIED` |
| **B.2** | Relationship terminates before account closure | `relationshipTerminatedAt: 2025-01-01`, `accountClosedAt: 2025-09-01` | `ACCOUNT_CLOSURE` (the later date) | `2030-09-01` | Clock triggers on `2025-09-01`, ignoring earlier termination date | `VERIFIED` |
| **B.3** | Simultaneous cessation | `accountClosedAt: 2025-03-15`, `relationshipTerminatedAt: 2025-03-15` | `SIMULTANEOUS` | `2030-03-15` | Clock resolves simultaneous event correctly | `VERIFIED` |
| **B.4** | Missing cessation events (relationship active) | `accountClosedAt: null`, `relationshipTerminatedAt: null` | `ONGOING_RELATIONSHIP` | `INDEFINITE_DURING_ACTIVE_RELATIONSHIP` | Status remains `RETENTION_ACTIVE`, erasure strictly prohibited | `VERIFIED` |
| **B.5** | Account reopened after closure | Prior closure: `2020-01-01`, `isAccountReopened: true` | `ACCOUNT_REOPENED` | `INDEFINITE_DURING_ACTIVE_RELATIONSHIP` | Status resets to `RETENTION_ACTIVE`, invalidating prior expiration | `VERIFIED` |
| **B.6** | Active Legal Hold applied to expired record | Closure: `2018-01-01` (8 years elapsed), `isLegalHold: true` | `LEGAL_HOLD` | `Frozen by Legal Hold` | Status is `LEGAL_HOLD`; erasure strictly blocked despite statutory 5-year lapse | `VERIFIED` |
| **B.7** | DSAR erasure requested during active retention | Account closed: `2024-01-01` (Year 2 of 5), DSAR erasure requested | `STATUTORY_RETENTION_ACTIVE` | Active until `2029-01-01` | Deletion refused with statutory citation: DPDP §17(1)(b) override & PMLA §12(1) | `VERIFIED` |
| **B.8** | Leap-year boundary (Feb 29 rollover) | Start date: `2024-02-29T12:00:00Z` + 60 months | Leap rollover clamp | `2029-02-28T12:00:00Z` | Year 2029 is non-leap; calendar clamp safely preserves February 28 (no March 1 spill) | `VERIFIED` |
| **B.9** | Timezone offset boundary (IST vs UTC) | Start date: `2025-12-31T23:30:00+05:30` (18:00 UTC) | Indian Standard Time preservation | `2030-12-31` | Calculates statutory year boundary without calendar date regression | `VERIFIED` |
| **B.10**| Active contracts invariant | `hasActiveLoansOrInvestments: true` | `ACTIVE_RELATIONSHIP` | `INDEFINITE_DURING_ACTIVE_RELATIONSHIP` | Ongoing loan or lender investment strictly blocks clock commencement | `VERIFIED` |

---

## 3. Leap-Year Calendar Rollover Implementation

To guarantee precision when calculating 60-month retention across leap years (e.g., February 29th, 2024 + 5 years), `StatutoryRetentionEngine.calculateRetentionEndDate` implements explicit day clamping:

```typescript
public static calculateRetentionEndDate(startDate: Date, months: number = 60): Date {
  const end = new Date(startDate.getTime());
  const originalDay = end.getUTCDate();
  const originalMonth = end.getUTCMonth();

  end.setUTCFullYear(end.getUTCFullYear() + Math.floor(months / 12));
  const remMonths = months % 12;
  if (remMonths > 0) {
    end.setUTCMonth(end.getUTCMonth() + remMonths);
  }

  // Leap-year rollover protection (Feb 29 -> Feb 28 on non-leap anniversary)
  if (originalMonth === 1 && originalDay === 29 && end.getUTCMonth() === 2) {
    end.setUTCDate(0); // Clamps back to last day of February (Feb 28)
  }

  return end;
}
```

---

## 4. DSAR Erasure Request Subordination Engine

Pursuant to **Section 17(1)(b) of the DPDP Act, 2023**, the provisions of Chapter III (Data Principal rights including Section 12 erasure) do not apply where personal data processing is necessary for compliance with any law for the time being in force in India.

The implementation in `evaluateDsarDeletionRequest` enforces this statutory subordination:
- If `isLegalHold === true`: Deletion rejected with reason `LEGAL_HOLD_ACTIVE: Deletion strictly prohibited due to active regulatory or judicial hold`.
- If `status === 'RETENTION_ACTIVE'`: Deletion rejected with reason `STATUTORY_RETENTION_ACTIVE: Data Principal erasure request subordinated to mandatory statutory record retention until YYYY-MM-DD. Statutory basis: DPDP Act 2023 Section 17(1)(b) override & PMLA Section 12(1)`.
- If `status === 'RETENTION_EXPIRED'` and `isLegalHold === false`: Deletion permitted under DPDP Section 12.

---

## 5. Final Domain B Audit Conclusion

The dual-clock retention engine correctly enforces the statutory distinction between transaction dates and customer relationship cessation dates, prevents premature deletion upon account reopening, preserves day integrity across leap-year boundaries, and strictly rejects unlawful erasure requests during active statutory retention.

**Final Classification for Domain B:** **VERIFIED**
