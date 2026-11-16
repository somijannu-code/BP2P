# Data Flow & Transaction Sequence Architecture

**Document Reference:** `docs/architecture/phase-2/DATA_FLOW_ARCHITECTURE.md`  
**Classification:** Systems Interaction & Transaction Data Flow Specification  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Design Mandate:** End-to-End Traceability; Asynchronous Resilience; Transaction Idempotency

---

## 1. Overview of Core Transaction Flows

This document details the exact sequence of data exchanges, cryptographic signatures, state transitions, and double-entry postings across the six foundational transaction lifecycles of the platform.

---

## 2. Sequence Diagram 1: Lender Inflow & Escrow 1 Virtual Deposit

```mermaid
sequenceDiagram
    autonumber
    actor Lender as Verified Lender
    participant Bank as Lender Bank (NetBanking/UPI)
    participant Trustee as Bank-Promoted Trustee (Escrow 1)
    participant Gateway as P2P Orchestration Gateway
    participant DB as PostgreSQL (Operational DB)
    participant Core as Apache Fineract (General Ledger)

    Lender->>Bank: Transfers ₹50,000 to Trustee Virtual Account (VA_L101)
    Bank->>Trustee: Clears via NEFT / RTGS / IMPS
    Trustee->>Trustee: Credits Escrow 1 Pool; Maps VA_L101
    Trustee->>Gateway: POST /webhooks/trustee/inflow (Signed HMAC-SHA256)
    Note over Gateway: Payload: { tx_id, va_id, amount: 5000000, utr: "UTR88192" }
    Gateway->>Gateway: Verify Webhook Signature & Idempotency Key
    Gateway->>DB: Record Inflow Transaction (Status: CONFIRMED)
    Gateway->>Core: Post Journal Entry (Dr: Escrow 1 Asset / Cr: Lender Payable)
    Gateway->>DB: Increment Lender Unallocated Escrow Float (+₹50,000)
    Gateway-->>Trustee: 200 OK (Webhook Processed)
    Gateway->>Lender: Send SMS/Email Confirmation (UTR: UTR88192)
```

---

## 3. Sequence Diagram 2: Loan Matching, Individual Approval & eSign

```mermaid
sequenceDiagram
    autonumber
    actor Lender as Verified Lender
    actor Borrower as Verified Borrower
    participant Gateway as P2P Orchestration Gateway
    participant Redis as Redis (Distributed Locks)
    participant DB as PostgreSQL
    participant ESP as eSign Service Provider (Digio/Leegality)

    Lender->>Gateway: GET /api/marketplace/recommendations?budget=5000000
    Gateway->>DB: Query Verified Loans (Grade A/B, Cap Checks)
    Gateway-->>Lender: Present Proposed Basket (50 loans @ ₹1,000 each)
    
    Lender->>Gateway: POST /api/marketplace/approve-basket (Basket_ID, Idempotency-Key)
    Gateway->>Redis: Acquire Redlock for 50 loans
    Gateway->>DB: Verify remaining funding headroom for each loan
    Gateway->>DB: INSERT INTO loan_allocations (50 records, status: PENDING_ESIGN)
    Gateway->>Redis: Release Redlock
    
    alt Loan reaches 100% funding commitment
        Gateway->>Gateway: Assemble Multiparty Loan Contract & KFS PDF/A
        Gateway->>ESP: Dispatch Contract for Aadhaar OTP eSign
        ESP->>Borrower: Send Aadhaar OTP Sign Request
        Borrower->>ESP: Authenticate with Aadhaar OTP
        ESP->>Gateway: Webhook: BorrowerSigned(Contract_ID, Cert_Hash)
        ESP->>Lender: Send Sign Notification
        Lender->>ESP: Authenticate & Digital Stamp
        ESP->>Gateway: Webhook: AllSignersComplete(Signed_PDF_URL)
        Gateway->>DB: Update Loan Status to "COOLING_OFF" (Timer = 72 Hours)
    end
```

---

## 4. Sequence Diagram 3: Cooling-Off Expiry & Atomic Disbursement

```mermaid
sequenceDiagram
    autonumber
    participant Daemon as Cooling-Off Monitoring Daemon
    participant Gateway as P2P Orchestration Gateway
    participant Trustee as Bank-Promoted Trustee (Escrow 1)
    participant Core as Apache Fineract Ledger
    participant DB as PostgreSQL
    actor Borrower as Borrower Bank Account

    Daemon->>Gateway: Check Expired Cooling-Off Loans (Age >= 72 Hours)
    Gateway->>DB: SELECT * FROM loans WHERE status = 'COOLING_OFF'
    
    Gateway->>Gateway: Generate Unique Disbursement ClientRef (UUIDv4)
    Gateway->>Trustee: POST /api/v1/escrow1/disburse (ClientRef, Loan_ID, Amount, Borrower_Bank)
    Trustee->>Borrower: Execute NEFT Transfer (Net Sanctioned Amount)
    Trustee->>Trustee: Transfer Platform Facilitation Fee to Operating Account
    Trustee-->>Gateway: Webhook: DisbursementSuccessful(UTR_992102)
    
    Gateway->>DB: Update Loan Status to "ACTIVE", Record UTR
    Gateway->>Core: Post Double-Entry Journal:
    Note over Core: Dr: Loan Principal Outstanding (₹1,00,000)<br/>Cr: Escrow 1 Bank Asset (₹97,640)<br/>Cr: Fee Revenue (₹2,360)
    Gateway->>Core: Activate Fineract Loan Schedule (24 Monthly Installments)
    Gateway->>Borrower: Alert: Funds Disbursed to Bank (UTR_992102)
```

---

## 5. Sequence Diagram 4: Borrower Repayment & Pro-Rata Distribution

```mermaid
sequenceDiagram
    autonumber
    participant Scheduler as Repayment Batch Scheduler (04:00 IST)
    participant NPCI as NPCI eNACH Rails / Sponsor Bank
    participant Trustee as Bank Trustee (Escrow 2)
    participant Gateway as P2P Orchestration Gateway
    participant Core as Apache Fineract Ledger
    actor Lender as Lender Bank Account

    Scheduler->>NPCI: Submit Daily eNACH Presentation Batch (T-0 Due Date)
    NPCI->>NPCI: Process Debits across Borrower Accounts
    NPCI->>Trustee: Credit Realized Funds into Escrow 2 Pool
    Trustee->>Gateway: Webhook: RepaymentRealized(Loan_ID, Amount: 477800 paise, UTR)
    
    Gateway->>Core: Post Journal Entry (Dr: Escrow 2 Asset / Cr: Principal & Interest)
    Gateway->>Gateway: Calculate Pro-Rata Share across Participating Lenders
    Note over Gateway: Slices computed down to exact paise using Largest Remainder Method
    
    Gateway->>Trustee: POST /api/v1/escrow2/batch-payout (Lender_Payout_List)
    Trustee->>Lender: Direct NEFT/IMPS Credit to Lender Verified Account
    Trustee-->>Gateway: Webhook: DistributionComplete(Batch_UTR)
    Gateway->>Gateway: Update Lender Portfolio Statement (Principal Repaid / Interest Yield)
    Gateway->>Lender: Send Monthly Repayment Realized Notification
```

---

## 6. Sequence Diagram 5: T+1 Escrow Aging Refund Flow

```mermaid
sequenceDiagram
    autonumber
    participant Daemon as Hourly Escrow Aging Daemon
    participant Gateway as P2P Orchestration Gateway
    participant DB as PostgreSQL
    participant Trustee as Bank Trustee (Escrow 1)
    participant Core as Apache Fineract Ledger
    actor Lender as Lender Bank Account

    Daemon->>Gateway: Scan Unallocated Inflows (AgeInBankWorkingDays > 1.0)
    Gateway->>DB: SELECT * FROM lender_inflows WHERE status = 'UNALLOCATED' AND created_at < NOW() - INTERVAL '1 DAY'
    
    loop For each Breached Inflow
        Gateway->>Gateway: Generate Unique Refund ClientRef
        Gateway->>Trustee: POST /api/v1/escrow1/refund (ClientRef, Lender_Bank_Details, Amount)
        Trustee->>Lender: Reverse NEFT Transfer to Originating Bank Account
        Trustee-->>Gateway: Webhook: RefundConfirmed(UTR_REFUND_112)
        Gateway->>DB: Update Inflow Status to "REFUNDED_AGING_BREACH"
        Gateway->>Core: Post Journal (Dr: Lender Payable / Cr: Escrow 1 Asset)
        Gateway->>Lender: Alert: "Unallocated funds refunded in compliance with RBI escrow aging rules."
    end
```
