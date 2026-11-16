# Dual-Escrow Architecture & Fund Flow Specification

**Document Reference:** `docs/product-spec/phase-2/ESCROW_AND_FUND_FLOW_SPECIFICATION.md`  
**Classification:** Fiduciary Banking Architecture & Trustee Integration Protocol  
**Governing Standard:** RBI NBFC-P2P Directions, 2025 (`RBI/DOR/2025-26/370`), Section on Escrow Accounts  
**Design Mandate:** Bank-Promoted Trustee Operation; Zero Balance-Sheet Commingling; Strict T+1 Clearing Discipline

---

## 1. Statutory Dual-Escrow Topology

Under the Reserve Bank of India Directions, 2025, an NBFC-P2P platform is strictly forbidden from handling customer funds on its own balance sheet. All funds must flow through at least two segregated escrow accounts operated by an independent, Bank-promoted Trustee company:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           TRUSTEE ESCROW TOPOLOGY                           │
├──────────────────────────────────────┬──────────────────────────────────────┤
│ ESCROW 1: LENDER ESCROW ACCOUNT      │ ESCROW 2: BORROWER ESCROW ACCOUNT    │
│ (Inflow & Disbursement Pool)         │ (Collection & Distribution Pool)     │
├──────────────────────────────────────┼──────────────────────────────────────┤
│ - Operated by Bank Trustee           │ - Operated by Bank Trustee           │
│ - Inflow: Deposits from verified     │ - Inflow: EMI repayments from        │
│   Lender bank accounts               │   Borrowers via eNACH / UPI AutoPay  │
│ - Outflow: Disbursed ONLY to verified│ - Outflow: Distributed pro-rata to   │
│   Borrower bank accounts upon        │   participating Lenders' bank        │
│   eSign completion & cooling-off     │   accounts or unallocated Escrow 1   │
│ - T+1 Rule: Unallocated funds return │ - Platform fees transferred to       │
│   to lender within regulatory aging  │   operational account ONLY on        │
│   window                             │   realized collections               │
└──────────────────────────────────────┴──────────────────────────────────────┘
```

---

## 2. End-to-End Fund Flow Mechanics

```mermaid
sequenceDiagram
    autonumber
    actor L as Verified Lender
    actor B as Verified Borrower
    participant E1 as Trustee Escrow 1 (Lender Pool)
    participant E2 as Trustee Escrow 2 (Borrower Pool)
    participant P2P as P2P Gateway (API Intermediary)
    participant Core as Apache Fineract Ledger
    participant Op as Platform Operational Account

    rect rgb(240, 248, 255)
    note right of L: Stage 1: Inflow & Allocation
    L->>E1: NetBanking / UPI Transfer (₹50,000)
    E1-->>P2P: Webhook: CreditReceived(Lender_VA, ₹50,000, UTR)
    P2P->>Core: Post Journal Entry (Dr Escrow 1 / Cr Lender Payable)
    P2P->>L: Update Dashboard: "Unallocated Funds in Escrow 1"
    end

    rect rgb(255, 250, 240)
    note right of B: Stage 2: Loan Funding & Disbursement
    L->>P2P: Individual Loan Approval (e.g. ₹10,000 to Borrower B)
    B->>P2P: eSign Loan Contract & KFS
    note over P2P: Statutory Cooling-Off Window Expires (3 Days)
    P2P->>E1: API Instruction: Disburse(Loan_ID, B_Bank_Account, ₹9,764)
    P2P->>Op: Transfer Platform Fee from Escrow 1 (₹236)
    E1->>B: NEFT/RTGS Transfer to Borrower's Verified Account
    E1-->>P2P: Webhook: DisbursementConfirmed(UTR_991823)
    P2P->>Core: Post Journal Entry (Dr Lender Payable / Cr Escrow 1 Asset)
    end

    rect rgb(245, 255, 245)
    note right of B: Stage 3: Repayment & Distribution
    B->>E2: eNACH Debit Execution (₹1,500 EMI)
    E2-->>P2P: Webhook: RepaymentRealized(Loan_ID, ₹1,500, UTR_5521)
    P2P->>Core: Post Journal Entry (Dr Escrow 2 Asset / Cr Loan Principal & Interest)
    P2P->>E2: API Instruction: ProRataPayout(Lender_Bank_Account, ₹1,485)
    P2P->>Op: Transfer Lender Platform Fee (₹15)
    E2->>L: Direct Credit to Lender Bank Account
    E2-->>P2P: Webhook: DistributionConfirmed
    end
```

---

## 3. The T+1 Bank Working Day Control (Escrow Aging Rule)

### 3.1 The Regulatory Requirement
Under the 2025 Directions, funds transferred by a lender into Escrow 1 must not sit idle. If a lender transfers funds for investment but those funds are not mapped and approved for a specific borrower within the prescribed regulatory period (typically $T+1$ bank working day from receipt), the platform cannot retain custody.

### 3.2 Automated Escrow Aging Daemon
The P2P Gateway executes an automated hourly monitoring daemon:
```
Every 60 Minutes:
  Scan Escrow 1 Unallocated Balances:
    For each (Lender, InflowTransaction):
      If AgeInBankWorkingDays(InflowTransaction) > 1.0 AND Status == 'UNALLOCATED':
        Flag Transaction: 'ESCROW_AGING_BREACH'
        Trigger Automated Refund Instruction:
          API.Trustee.InitiateRefund(Lender.VerifiedBankAccount, InflowTransaction.Amount)
        Update Ledger:
          Post Journal (Dr Lender Payable / Cr Escrow 1 Asset)
        Alert Lender:
          SMS/Email: "Unallocated funds returned to your verified bank account in compliance with RBI escrow aging rules."
```

---

## 4. Exceptional Scenarios, Reversals & Failsafe Handling

| Exception Event | Detection Mechanism | Automated System Reaction & Failsafe |
|:---|:---|:---|
| **Failed Disbursement (NEFT/RTGS Return)** | Bank Trustee webhook: `DISBURSEMENT_REJECTED` (Account closed / invalid IFSC) | Funds return to Escrow 1. Loan status paused. Borrower alerted to update bank mandate. Reattempt within 24 hours or cancel loan allocation and restore lender funds. |
| **Partial EMI Repayment** | Borrower bank account has insufficient balance; mandate clears partial amount (e.g., ₹500 of ₹1,500) | Funds deposited in Escrow 2. System applies regulatory waterfall: (1) Penal charges, (2) Interest, (3) Principal. Pro-rata distribution executed for realized ₹500. Remainder marked overdue (DPD = 1). |
| **Unauthorized Inflow (Third-Party Account)** | Inflow received from bank account whose name/number does not match registered lender KYC | Escrow 1 rejects transaction or flags `UNMAPPED_SOURCE`. Automated reverse-NEFT initiated returning 100% of funds to origin bank within 24 hours. |
| **Network Timeout During Disbursement API** | API call to Trustee times out without HTTP response | Gateway marks transaction `DISBURSEMENT_PENDING_ENQUIRY`. Idempotency key preserved. Background reconciliation worker queries Trustee API status using `QueryUTRByClientRef`. Never issues duplicate disbursement. |

---

## 5. Daily Three-Way Reconciliation Protocol

To prevent financial leakage, an automated Three-Way Reconciliation job runs daily at **06:00 IST**:

$$\text{Bank Trustee Ledger (MT940 / API Feed)} \equiv \text{P2P Gateway Transaction Logs} \equiv \text{Apache Fineract General Ledger}$$

### Reconciliation Rules:
1. Every credit in Escrow 1 must map to a registered `lender_inflows` row and an Apache Fineract journal credit.
2. Every debit in Escrow 1 must map to a verified `loan_disbursements` row with confirmed bank UTR.
3. Every credit in Escrow 2 must map to a `borrower_repayments` row.
4. Every debit in Escrow 2 must map to a verified `lender_distributions` row or a platform fee debit.
5. If any variance is detected:
   - System immediately locks automated payment triggers.
   - P0 Critical Alert dispatched to Principal Finance Officer, Chief Technology Officer, and Internal Auditor.
   - Incident ticket created with aging clock.
