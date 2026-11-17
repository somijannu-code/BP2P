# Phase 10 Staging Test Fixtures & Synthetic Persona Catalog
## Deterministic Test Data for Institutional UAT & Operations Verification

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Parent Phase:** Phase 9.1 — Regulatory Accuracy & Final Evidence Corrections  
**Current Phase:** Phase 10 — Controlled Staging Deployment, End-to-End UAT & Operational Acceptance  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Date:** 2026-11-17T13:59:00+05:30  
**Environment:** Staging (`NODE_ENV=staging`)  
**Seeding Script:** `scripts/seed-staging-data.ts`  

---

## 1. Synthetic Data & Privacy Guarantees

In strict compliance with **PMLA 2002**, **RBI KYC Master Directions 2025**, and Section 4 of **AGENTS.md**:
1. **Zero Real Customer PII:** No real customer names, Aadhaar numbers, PANs, bank accounts, or residential addresses are used.
2. **Explicit Sandbox Labeling:** All seeded names and narrative records bear the explicit prefix `[SANDBOX DEMO]`.
3. **Format Compliance:** Synthetic PANs adhere to standard regex (`[A-Z]{5}[0-9]{4}[A-Z]`), masked Aadhaar follows `XXXX-XXXX-1234`, and IFSC codes match standard 11-character bank branch identifiers (`HDFC0001234`).
4. **Idempotent Seeding:** `scripts/seed-staging-data.ts` executes safely across multiple runs without duplicating records or corrupting relational keys (`ON CONFLICT DO NOTHING / UPDATE`).

---

## 2. The 10 Staging Personas

```
+----------------------------------------------------------------------------------------------------+
|                                    10 STAGING PERSONAS CATALOG                                     |
+----+-----------------------+------+-----------------------+---------------------+------------------+
| #  | Persona Code          | ID   | Full Name             | Email               | Status / Role    |
+----+-----------------------+------+-----------------------+---------------------+------------------+
| 1  | BORROWER_APPLICANT    | 1001 | Rahul [DEMO] Verma    | rahul.applicant@... | PENDING_VERIF    |
| 2  | BORROWER_VERIFIED     | 1002 | Priya [DEMO] Sharma   | priya.verified@...  | ACTIVE (KYC OK)  |
| 3  | BORROWER_REJECTED     | 1003 | Amit [DEMO] Kumar     | amit.rejected@...   | BLOCKED (KYC REJ)|
| 4  | LENDER_VERIFIED       | 2001 | Vikram [DEMO] Malhotra| vikram.lender@...   | ACTIVE (Signed)  |
| 5  | LENDER_PENDING        | 2002 | Sunita [DEMO] Patel   | sunita.pending@...  | PENDING_VERIF    |
| 6  | OPS_MAKER             | 3001 | Rajesh [DEMO] OpsMaker| ops.maker@...       | ACTIVE (Maker)   |
| 7  | OPS_CHECKER           | 3002 | Anita [DEMO] Checker  | ops.checker@...     | ACTIVE (Checker) |
| 8  | COMPLIANCE_OFFICER    | 4001 | Suresh [DEMO] AMLOff  | compliance.rev@...  | ACTIVE (AML Lead)|
| 9  | GRIEVANCE_OFFICER     | 5001 | Meera [DEMO] Iyer(GRO)| gro.officer@...     | ACTIVE (GRO)     |
| 10 | SUSPENDED_USER        | 6001 | Farhan [DEMO] Sanction| farhan.suspended@...| SUSPENDED        |
+----+-----------------------+------+-----------------------+---------------------+------------------+
```

### Detailed Persona Profiles:

#### Persona 1: Borrower Applicant (`BORROWER_APPLICANT`)
- **Participant ID:** `1001`
- **Purpose:** Demonstrates top-of-funnel borrower registration, incomplete profile state, pending PAN verification, and unconsented initial journey.
- **Attributes:** Monthly Income ₹45,000, Credit Bureau Score 680, FOIR 42.00%, Status: `PENDING_VERIFICATION`.

#### Persona 2: Borrower with Completed Sandbox KYC (`BORROWER_VERIFIED`)
- **Participant ID:** `1002`
- **Purpose:** Demonstrates full loan origination, explicit lender allocation, live loan servicing, repayment processing, and DPDP consent tracking.
- **Attributes:** Monthly Income ₹95,000, Credit Bureau Score 790, Bank Penny-Drop Verified (`HDFC0001234`), Status: `ACTIVE`.
- **Associated Loans:** Loan 201 (Active, ₹50,000), Loan 202 (Delinquent, ₹30,000), Loan 203 (Settled/Closed, ₹25,000).

#### Persona 3: Borrower with Rejected Sandbox KYC (`BORROWER_REJECTED`)
- **Participant ID:** `1003`
- **Purpose:** Demonstrates automated KYC rejection due to name mismatch on PAN issuing facility, adverse credit findings, and consent withdrawal.
- **Attributes:** Bureau Score 590, KYC Status: `KYC_REJECTED`, Consent Status: `WITHDRAWN`, Status: `BLOCKED`.

#### Persona 4: Lender with Completed Onboarding (`LENDER_VERIFIED`)
- **Participant ID:** `2001`
- **Purpose:** Demonstrates Model A manual marketplace browsing, explicit borrower selection, KFS confirmation, bid placement, and risk declaration execution under RBI Paragraph 46.
- **Attributes:** Bank Verified (`ICIC0000456`), Unallocated Escrow Float: ₹85,000, Risk Declaration Signed: Yes, Active Allocations: 3 loans.

#### Persona 5: Lender with Pending Verification (`LENDER_PENDING`)
- **Participant ID:** `2002`
- **Purpose:** Demonstrates onboarding restriction; lender cannot browse or place bids until bank account verification and risk declaration are completed.
- **Attributes:** Bank Status: `PENDING`, Risk Declaration: `NULL`, Status: `PENDING_VERIFICATION`.

#### Persona 6: Operations Maker (`OPS_MAKER`)
- **Participant ID:** `3001`
- **Purpose:** Initiates underwriting reviews, manual KYC checks, collections contact logging, and settlement quote calculations.
- **Role Invariant:** Cannot approve cases or loans that it initiated (`chk_maker_checker_distinct`).

#### Persona 7: Operations Checker (`OPS_CHECKER`)
- **Participant ID:** `3002`
- **Purpose:** Independent reviewer authorized to approve loans, release settlement quotes, issue NOCs, and finalize credit evaluations.
- **Role Invariant:** Mutually exclusive from Maker; cannot review cases where Maker ID matches Checker ID.

#### Persona 8: Compliance Reviewer (`COMPLIANCE_OFFICER`)
- **Participant ID:** `4001`
- **Purpose:** Investigates AML sanctions alerts, reviews PEP declarations, performs Enhanced Due Diligence (EDD), and tracks DPDP compliance.
- **Role Invariant:** Read-only access to financial balances; cannot mutate financial ledgers.

#### Persona 9: Grievance Redressal Officer (`GRIEVANCE_OFFICER`)
- **Participant ID:** `5001`
- **Purpose:** Designated GRO fulfilling RBI NBFC-P2P Directions Paragraphs 51–53. Reviews participant tickets, manages 30-day escalation SLA, and issues resolution summaries.

#### Persona 10: Suspended User (`SUSPENDED_USER`)
- **Participant ID:** `6001`
- **Purpose:** Demonstrates fail-safe account locking upon a confirmed synthetic sanctions match against UNSC/UAPA mock lists.
- **Status:** `SUSPENDED` — All login, bidding, and borrowing operations return HTTP 403.

---

## 3. Operational Test Fixtures Generated

| Fixture Domain | Key Records Created | Purpose in Staging UAT |
| :--- | :--- | :--- |
| **Loan Origination** | Loan 201 (₹50k Active)<br>Loan 202 (₹30k Delinquent)<br>Loan 203 (₹25k Closed) | Model A explicit lender funding, loan contract execution, and lifecycle tracking. |
| **Model A Bids** | Allocation 501 (₹50k)<br>Allocation 502 (₹30k)<br>Allocation 503 (₹25k) | Verifies single borrower limit (<= ₹50,000) and explicit lender affirmative approval. |
| **Repayments** | Repayment 801 (₹4,478.14)<br>Repayment 802 (₹4,478.14) | Double-entry waterfall split: Principal, Interest, Platform Fee, Net Lender Payout. |
| **Delinquency** | Case `CASE-UUID-COL-202` (62 DPD, ₹7,060 overdue) | Testing responsible collections, call logging, and SMA-2 classification. |
| **Settlement & NOC**| Quote `SETTLE-QUOTE-UUID-202`<br>NOC `NOC-LOAN-203` | Verifies early payoff waiver calculations and tamper-evident cryptographic NOC issuance. |
| **Compliance Cases**| Case 1: KYC Review (Maker-Checker)<br>Case 2: Sanctions Match (Suspension) | Testing maker-checker separation and automated AML defense rules. |
| **Grievance Tickets**| Ticket 001: Disputed Charges (Resolved)<br>Ticket 002: Tax Statement (Open) | Testing GRO workflow, category taxonomy, and 30-day statutory SLA. |
| **Reconciliation** | Exception 1: Timing Lag (Resolved)<br>Exception 2: Unmatched Credit (Open) | Testing 5-way reconciliation exceptions between Trustee Bank MT940 and platform ledger. |

---

## 4. Execution & Verification Evidence

```bash
$ npx tsx scripts/seed-staging-data.ts
# Output:
# Seeding deterministic staging personas and test fixtures...
# Staging personas and operational fixtures seeded successfully!
# Seed summary: {
#   "personasCreated": 10,
#   "loansSeeded": 3,
#   "allocationsSeeded": 3,
#   "repaymentsSeeded": 2,
#   "collectionCasesSeeded": 1,
#   "grievanceTicketsSeeded": 2,
#   "amlCasesSeeded": 2,
#   "reconciliationExceptionsSeeded": 2
# }
```
