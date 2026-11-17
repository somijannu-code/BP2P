# SYSTEM INTEGRATION ARCHITECTURE

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Security & Gate Status:** FAIL-CLOSED (Sandbox Simulator Mode, Zero Live Bank Execution)

---

## 1. Architectural Overview & Component Topology

The LenDenClub P2P Lending Platform is structured as an institutional-grade, multi-tenant financial platform designed to comply strictly with the Reserve Bank of India (RBI) Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (Reference: RBI/DOR/2025-26/370, dated 28 November 2025), the Digital Personal Data Protection (DPDP) Act, 2023, and the Prevention of Money Laundering Act (PMLA), 2002.

The architecture enforces **Model A (Manual Marketplace & Explicit Individual Lender Selection)**, completely prohibiting algorithmic pooling, auto-investment, fund intermediation, and automated borrower assignment.

### 1.1 High-Level Component Topology

```mermaid
flowchart TD
    subgraph UI_Layer ["Presentation & Interaction Layer (Next.js 14 / React / Tailwind)"]
        BorrowerUI["Borrower Portal<br/>(Onboarding, KYC Tracker, Apply, Repayments)"]
        LenderUI["Lender Workspace<br/>(Manual Marketplace, Affirmative Consent, Portfolio)"]
        OpsUI["Operations & Compliance Workspace<br/>(Maker-Checker, AML Queue, 5-Way Recon, Grievances)"]
    end

    subgraph Security_Gate ["Security, RBAC & Regulatory Execution Gate"]
        RBAC["Server-Side RBAC Guard<br/>(8 Roles: BORROWER, LENDER, OPERATIONS, COLLECTIONS, ADMIN, SYSTEM, COMPLIANCE, GRO)"]
        RegGate["Regulatory Execution Gate<br/>(isRbiRegistrationGranted: false -> FAIL-CLOSED)"]
        FinGate["Financial Execution Gate<br/>(LIVE_ESCROW_ENABLED: false -> SANDBOX_SIMULATOR)"]
    end

    subgraph Core_Services ["Core Domain Services Layer"]
        OnboardingSvc["Customer Onboarding & Identity Engine<br/>(PAN, Penny-Drop Bank, CKYC, Digilocker)"]
        ConsentEngine["Consent & Privacy Engine<br/>(DPDP Act Purpose Matrix, SHA-256 Audit Records)"]
        UWEngine["Automated Underwriting Engine<br/>(FOIR, Credit Risk Score, CIBIL Tiering)"]
        MarketplaceSvc["Model A Manual Marketplace<br/>(Slice Splitting, Single-Borrower ₹50k Cap)"]
        ServicingEngine["Loan Servicing & Amortisation Engine<br/>(Itemized Schedule, Accruals, DPD Tracking)"]
        WaterfallSvc["Repayment Waterfall Allocation<br/>(Leg 1: Charges -> Leg 2: Interest -> Leg 3: Principal)"]
        DelinquencySvc["Delinquency & Collections Service<br/>(DPD Classification, PTP Tracking, FPC Separation)"]
        SettlementSvc["Settlement & Cryptographic NOC Service<br/>(Prepayment Payoff Quotes, SHA-256 Digest)"]
        ReconEngine["Servicing 5-Way Reconciliation Engine<br/>(Fineract, Escrow, Bank Statement, Core Ledger, Schedule)"]
    end

    subgraph Ledger_Layer ["Financial Accounting & Core Banking (Fineract 1.10 GL)"]
        DoubleEntry["Balanced Double-Entry Journal Engine<br/>(Integer Paise Arithmetic, Zero Balance Invariant)"]
        FineractOutbox["Fineract Outbox Transaction Processor<br/>(Idempotency Key Verification, State Replay Guard)"]
        TrialBalance["Automated Trial Balance Generator<br/>(Total Debits == Total Credits Validation)"]
    end

    subgraph Persistence_Layer ["Storage & Audit Layer (PGlite / PostgreSQL)"]
        CoreDB[(PostgreSQL 16 Schema<br/>Core Tables, Audit Logs, Journal Entries)]
        AuditLog[(Immutable Audit Trail<br/>Regulatory Consent Proofs, Hash Verification)]
    end

    BorrowerUI --> Security_Gate
    LenderUI --> Security_Gate
    OpsUI --> Security_Gate

    Security_Gate --> Core_Services
    Core_Services --> Ledger_Layer
    Ledger_Layer --> Persistence_Layer
    Core_Services --> Persistence_Layer
```

---

## 2. Cross-Module Connection Points (13 Integration Junctions)

Phase 8 validates all 13 critical integration junctions across the platform lifecycle:

| Junction # | Integration Boundary | Upstream Service | Downstream Service | Protocol & Contract | Verification Gate |
|---|---|---|---|---|---|
| **J-01** | User Authentication & RBAC | Next.js API Routes / Session | `rbac.ts` (`assertRole`) | Server-side HTTP Header / Token evaluation | 403 Forbidden on role mismatch |
| **J-02** | Customer Onboarding to KYC | `BorrowerOnboardingWizard` | `CustomerOnboardingService` | REST JSON (`/api/v1/onboarding/borrower`) | PAN checksum + name match score >= 70% |
| **J-03** | Statutory Consent Capture | Onboarding Form | `ConsentManagementService` | SHA-256 digest + IP/Timestamp recording | DPDP purpose legality check |
| **J-04** | Bank Penny-Drop Verification | Onboarding Verification | `BankVerificationService` | Sandbox NPCI/IMPS penny-drop simulator | 100 paise credit match + Name match score |
| **J-05** | Credit Bureau & Underwriting | Loan Application Wizard | `UnderwritingEngine` | Evaluates CIBIL score, FOIR, declared debts | FOIR <= 60% rule rejection |
| **J-06** | Approved Loan Listing | Underwriting Decision | `MarketplaceService` | Inserts into `marketplace_listings` | Anonymized borrower profile |
| **J-07** | Model A Investment & Slice Funding | `ManualMarketplaceView` | `InvestmentCommitService` | Explicit lender affirmative consent payload | ₹50k single-borrower cap check |
| **J-08** | Loan Disbursement to Servicing | Marketplace Full Funding | `LoanServicingService` | Initializes `loan_servicing_accounts` | Pre-disbursement regulatory gate check |
| **J-09** | Repayment Waterfall Allocation | `BorrowerRepaymentPortal` | `RepaymentAllocationService` | 4-leg waterfall instruction (Paise integers) | Double-entry journal equilibrium |
| **J-10** | Delinquency & Fair Practices | Servicing Schedule Tick | `DelinquencyService` | DPD calculation -> SMA-0/1/2, NPA bucket | FPC segregation: Zero financial mutation |
| **J-11** | Full Settlement & NOC | Servicing Portal / Ops | `LoanSettlementService` | Generates quote UUID + validates balance | SHA-256 cryptographic digest issuance |
| **J-12** | Core Escrow 5-Way Reconciliation | Daily Operations Ops | `ServicingReconciliationEngine` | Compares 5 independent ledger records | `INTERNAL_RECORDS_MATCHED` status |
| **J-13** | Immutable Regulatory Audit | All State Transitions | Database Trigger / Audit Engine | Appends to `compliance_audit_logs` | SHA-256 tamper-evident chain |

---

## 3. Financial Ledger & Core Banking Engine (Fineract 1.10 GL)

All financial mutations are processed through strict balanced double-entry accounting using 64-bit integer paise arithmetic.

### 3.1 Accounting Rule Engine Invariants

1. **Integer Arithmetic Only:** All calculations (`principal_paise`, `interest_paise`, `fee_paise`, `penal_paise`) operate strictly in integer paise. Floating-point currency calculations are rejected at the compiler and runtime levels.
2. **Zero-Sum Equilibrium:** For every journal entry:
   $$\sum \text{Debits (paise)} - \sum \text{Credits (paise)} = 0$$
   Any unbalanced transaction triggers an immediate database transaction rollback and a `LedgerUnbalancedException`.
3. **Idempotency Key Enforcement:** Every journal posting requires a unique `idempotency_key`. Replays of duplicate keys are intercepted and returned without double-posting.
4. **Non-Mutating Compensating Reversals:** Once committed to the general ledger, journal records are immutable. Corrections must be executed via compensating debit/credit reversal entries referencing the original journal entry ID.

### 3.2 Dual-Escrow Topology (Model A Mandate)

```
[Borrower Bank Account]
         │ (Repayment ACH / UPI)
         ▼
[Trustee Collection Escrow Account] ──(4-Leg Waterfall Allocation)──┐
         │                                                           ▼
         │                                             [Platform Revenue / Fee]
         ▼
[Trustee Disbursement / Payout Escrow Account]
         │
         ▼ (Disbursement / Return of Principal & Interest)
[Lender Bank Account]
```

Under Model A regulations:
- The platform maintains zero balance custody.
- All funds transit directly through ICICI Trustee Collection Escrow and ICICI Trustee Disbursement Escrow.
- No auto-pooling or co-mingling of borrower repayments into omnibus lender investment pools is permitted.

---

## 4. Servicing, Repayment Waterfall & Delinquency Engine

### 4.1 Strict 4-Leg Repayment Waterfall

When a repayment arrives from a borrower, `RepaymentAllocationService.allocateRepayment` distributes the gross received amount in the following immutable sequence:

1. **Leg 1: Statutory & Operational Charges:** Unpaid bounced payment fees, servicing recovery costs, or platform penal charges.
2. **Leg 2: Accrued Past-Due Interest:** Overdue interest from prior installments.
3. **Leg 3: Current Month Accrued Interest:** Contractual interest due for the current installment period.
4. **Leg 4: Principal Reduction:** Remaining funds applied directly to amortize outstanding principal. Excess funds (if any) reduce future principal balance without prepayment penalty.

### 4.2 Delinquency Classification & Regulatory Bucketing

Installments are tracked against due dates using Days Past Due (DPD) metrics:

| DPD Range | Regulatory Classification | Servicing Action | Collections Channel | Fair Practices Code Gate |
|---|---|---|---|---|
| **0 Days** | Current (Regular) | Standard billing reminder | Automated SMS / Email | Normal servicing |
| **1 – 30 Days** | SMA-0 (Special Mention Account) | Soft reminder & self-service PTP | Soft telephony / App prompt | 08:00 – 19:00 calling window |
| **31 – 60 Days** | SMA-1 | Case assignment to Collections Officer | Direct contact by designated officer | Mandatory call recording & log |
| **61 – 90 Days** | SMA-2 | Formal legal demand notice | Escalated recovery outreach | Zero physical visits without notice |
| **> 90 Days** | Non-Performing Asset (NPA) | Restructuring / Settlement offer | Legal & Ombudsman notice | Zero harassment / Fair practice audit |

### 4.3 Fair Practices Separation Invariant

Collections officers and delinquency workflow agents have **read-only access** to repayment schedules and are strictly prohibited from mutating financial ledger records, waiving principal, or altering interest calculations directly. Waivers must be approved by an independent Operations Checker.

---

## 5. Settlement, Prepayment Payoff Quotes & Cryptographic NOC

### 5.1 Payoff Calculation & Quote UUID

When a borrower requests loan foreclosure or full settlement:
1. `LoanSettlementService.generatePayoffQuote` computes exact outstanding principal, pro-rated interest accrued up to the quote generation timestamp, and waives 100% of future unaccrued interest (per RBI Digital Lending Guidelines prohibiting foreclosure penalties on floating/individual loans).
2. The quote is assigned a cryptographically unique `quote_uuid` with a strict expiration window (e.g., 48 hours).

### 5.2 Cryptographic NOC Generation

Upon receipt and allocation of the exact payoff amount:
1. The loan account status transitions to `CLOSED`.
2. `LoanSettlementService` computes a SHA-256 cryptographic digest across:
   $$\text{Digest} = \text{SHA256}(\text{loan\_id} \parallel \text{borrower\_id} \parallel \text{final\_settlement\_amount} \parallel \text{closure\_timestamp})$$
3. A tamper-evident No Objection Certificate (NOC) is generated and stored in `loan_settlement_records`, providing mathematical proof of debt clearance.

---

## 6. Servicing 5-Way Reconciliation Engine

The platform implements daily multi-way reconciliation across five distinct sources of record:

1. **Core Database Servicing Records:** Installment schedules and active account balances.
2. **Double-Entry General Ledger:** Journal debits and credits in the core accounting engine.
3. **Trustee Escrow Bank Statements:** Simulated bank transaction feeds from ICICI Trustee Escrow.
4. **Fineract 1.10 Outbox Queue:** Pending and committed core banking transactions.
5. **Payment Gateway Provider Logs:** Webhook and settlement reports from sandbox NPCI / UPI rails.

### 6.1 Settlement Stage Integrity

In compliance with truth-in-status and regulatory audit rules, sandbox reconciliations report `INTERNAL_RECORDS_MATCHED` when all internal ledger, schedule, and simulated feeds align. The engine strictly avoids falsely asserting `BANK_SETTLEMENT_VERIFIED` until genuine external banking gateway APIs are connected with live institutional credentials.

---

## 7. Regulatory & Financial Execution Gates

The platform incorporates hardcoded, server-side execution barriers:

```typescript
export class RegulatoryExecutionGate {
  private static readonly isRbiRegistrationGranted: boolean = false;

  public static assertDisbursementAllowed(): void {
    if (!this.isRbiRegistrationGranted) {
      throw new RegulatoryGateViolationException(
        "FAIL-CLOSED: Live loan disbursement is prohibited. Platform is operating under Model A Pre-Disbursement Sandbox Testbed mode pending formal RBI NBFC-P2P Certificate of Registration."
      );
    }
  }
}
```

- **Disbursement Barrier:** All live fund movements out of escrow are locked fail-closed.
- **Environment Invariant:** `FINANCIAL_ENVIRONMENT = 'sandbox'`, `LIVE_ESCROW_ENABLED = false`.
- **Zero Live Contamination:** No actual real-world money is transferred; all financial executions run in authenticated local sandbox mode.
