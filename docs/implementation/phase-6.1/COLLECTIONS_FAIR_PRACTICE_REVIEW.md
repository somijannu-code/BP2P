# COLLECTIONS & FAIR PRACTICE CODE COMPLIANCE REVIEW

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/lib/servicing/collections.ts` & Case Management API  
**Status:** **AUDITED, HARDENED & VERIFIED**  

---

## 1. Regulatory Context & Statutory Mandates

Under the Reserve Bank of India regulatory regime governing Non-Banking Financial Company – Peer to Peer Lending Platforms (NBFC-P2P), recovery mechanisms must strictly adhere to the Fair Practices Code (FPC) and the overarching RBI circular on debt recovery:
- **RBI Master Directions – NBFC-P2P (2017 & amendments up to August 2024)**: Paragraph 13 establishes that platforms are responsible for ensuring that recovery processes avoid harassment, coercive tactics, and breach of borrower privacy.
- **RBI Circular RBI/2022-23/108 (DOR.ORG.REC.65/21.04.158/2022-23)** dated August 12, 2022 (*"Outsourcing of Financial Services — Responsibilities of regulated entities employing Recovery Agents"*):
  - Strictly restricts contact hours for recovery communications to **08:00 hrs to 19:00 hrs Indian Standard Time (IST)**.
  - Expressly prohibits persistent calls, inappropriate messages, contacting friends/relatives or unauthorized third parties, and harassment.
  - Requires regulated entities to maintain complete recorded audit logs of every debtor interaction.

---

## 2. Contact Window Implementation & Time-Zone Verification

### Enforcement Algorithm
The contact window validation is codified in `src/lib/servicing/collections.ts` via `isWithinPermittedContactHours(targetDate: Date = new Date()): boolean`.

```typescript
export function isWithinPermittedContactHours(targetDate: Date = new Date()): boolean {
  // Enforce Indian Standard Time (UTC+05:30)
  const utcMillis = targetDate.getTime() + (targetDate.getTimezoneOffset() * 60000);
  const istMillis = utcMillis + (5.5 * 3600000);
  const istDate = new Date(istMillis);

  const hours = istDate.getHours();
  const minutes = istDate.getMinutes();
  const totalMinutes = hours * 60 + minutes;

  // Permitted window: 08:00 AM (480 mins) to 07:00 PM (1140 mins)
  return totalMinutes >= 480 && totalMinutes < 1140;
}
```

### Verification Test Matrix (Automated in `tests/phase6-1-remediation.test.ts`)
| Test Scenario | Timestamp Evaluated | IST Equivalent | Expected Result | Verified Result |
| :--- | :--- | :--- | :--- | :--- |
| **Morning Permitted** | `2026-11-16T04:00:00Z` | `09:30 AM IST` | Permitted (`true`) | Pass (`true`) |
| **Afternoon Permitted** | `2026-11-16T09:30:00Z` | `03:00 PM IST` | Permitted (`true`) | Pass (`true`) |
| **Evening Permitted Boundary** | `2026-11-16T13:29:00Z` | `06:59 PM IST` | Permitted (`true`) | Pass (`true`) |
| **Night Prohibited (After 19:00)** | `2026-11-16T16:00:00Z` | `09:30 PM IST` | Prohibited (`false`) | Pass (`false`) |
| **Early Morning Prohibited (Before 08:00)** | `2026-11-16T01:30:00Z` | `07:00 AM IST` | Prohibited (`false`) | Pass (`false`) |
| **Late Night Prohibited** | `2026-11-16T18:30:00Z` | `12:00 Midnight IST` | Prohibited (`false`) | Pass (`false`) |

Attempts to log an outbound debtor contact outside 08:00–19:00 IST reject with status `CONTACT_RESTRICTED_BY_REGULATION`.

---

## 3. Financial Immutability Barrier & Separation of Duties (SoD)

### Separation of Duties Principle
A critical defect identified in peer review of operational architectures is when recovery staff possess API authority to alter loan principal, adjust overdue balances, or forgive debt to close collection cases. 

In `lendenclub-p2p-platform`:
1. **Zero Balance Mutation Authority**: The role `COLLECTIONS_AGENT` is strictly segregated from financial posting authority.
2. **Endpoint Defense**: The endpoint `/api/v1/servicing/loans/[id]/repayments` is protected by `RBACGuard.requireRoles(['FINANCIAL_OPS_ADMIN', 'SYSTEM_SERVICE'])`. Inbound repayment submissions or balance adjustment requests from `COLLECTIONS_AGENT` or `RECOVERY_OFFICER` are rejected with HTTP 403 Forbidden:
   ```json
   {
     "error": "Forbidden",
     "message": "Collections agents are restricted from modifying loan financial balances."
   }
   ```
3. **Promise-to-Pay (PTP) Segregation**: PTP commitments recorded via `recordPromiseToPay` update the operational table `promise_to_pay_records`. A PTP alters **zero** ledger lines, does **not** cure DPD, and does **not** decrement outstanding installment dues. It only adjusts case prioritization and follow-up schedules.

---

## 4. Operational Case Workflow & Dispute Escalation

```mermaid
flowchart TD
    D[Delinquency Triggered: DPD >= 1] --> C[Open Collection Case in collection_cases]
    C --> A[Assign Recovery Officer]
    A --> W{Current Time in 08:00 - 19:00 IST?}
    W -- No --> H[Hold Outbound Contact; Record Queued Follow-up]
    W -- Yes --> CA[Initiate Permitted Contact: Call / Notice]
    CA --> Log[Log Action in collection_case_actions]
    CA --> Res{Borrower Response}
    Res -- PTP Offered --> PTP[Record PTP in promise_to_pay_records]
    Res -- Dispute Raised --> DISP[Escalate to Grievance Redressal Officer]
    Res -- Refusal to Pay --> ESC[Escalate Severity to HIGH / LEGAL_NOTICE]
    PTP --> PayCheck{Payment Realized?}
    PayCheck -- Yes via Waterfall --> Cure[Delinquency Service Cures DPD]
    PayCheck -- Broken PTP --> Reopen[Flag PTP Broken; Re-escalate Priority]
```

### Dispute Escalation Protocol
When a borrower raises a formal dispute (e.g., claiming misallocated payment or identity theft):
- The collection case status is flagged `DISPUTED`.
- Active recovery outbound calls are suspended immediately.
- The case is routed to the Grievance Redressal Officer (GRO) under Section 13 of the RBI P2P Master Directions.

---

## 5. Sandbox Safety & Isolation Guarantees

In alignment with our strict sandbox operating requirements:
1. **No Live Telephony**: Outbound telephony integrations (Twilio, Exotel) operate in mock mode. Zero audio calls or automated dialers are triggered against external telephone networks.
2. **No External SMS / WhatsApp Messages**: All SMS and messaging dispatches are captured in local audit logs (`collection_case_actions` and `in_app_notifications`). Zero actual cellular SMS or WhatsApp notifications are sent.
3. **Audit Completeness**: Every simulated collection action records:
   - Action type (`PHONE_CALL`, `WRITTEN_NOTICE`, `FIELD_VISIT_SCHEDULED`, `PTP_RECORDED`, `DISPUTE_LOGGED`).
   - Action timestamp in UTC and IST.
   - Performed by `user_id`.
   - Debtor response and notes.
   - Permitted contact hour validation flag (`is_permitted_hours: true`).

---

## 6. Verification Summary

- [x] **08:00–19:00 IST contact window**: Enforced via timezone-aware calculation and covered by automated tests.
- [x] **Separation of duties**: Collections agents blocked from financial ledger mutations via RBAC.
- [x] **Promise-to-Pay integrity**: PTP tracking without unauthorized balance adjustments or premature DPD cure.
- [x] **Sandbox safety**: 100% simulated messaging; zero live telecommunications or external harassment vectors.
