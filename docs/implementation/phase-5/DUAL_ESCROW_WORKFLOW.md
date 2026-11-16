# Dual Escrow Transaction Workflow & Fund Flow

**Subsystems:** Trustee Escrow, Double-Entry Ledger, P2P Subledger  
**Regulatory Citation:** RBI Master Directions 2017 §9(1) - "Maintenance of Escrow Accounts"  

---

## 1. End-to-End Fund Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Lender as Co-Funding Lender
    participant Escrow1 as ICICI Disbursement Escrow
    participant Platform as LenDenClub Platform Ledger
    participant Trustee as ICICI Trusteeship Services
    actor Borrower as Verified Borrower
    participant Escrow2 as ICICI Collection Escrow

    Note over Lender, Escrow1: Stage 1: Capital Commitment & Escrow Receipt
    Lender->>Escrow1: NetBanking / UPI Transfer (Committed Slices)
    Escrow1->>Platform: Inward Fund Notification / MT940 Credit
    Platform->>Platform: Post Subledger Credit (Lender Allocated Capital)

    Note over Platform, Borrower: Stage 2: 100% Funding & Disbursal
    Platform->>Platform: Verify Loan 100% Funded & Agreement eSigned
    Platform->>Trustee: Send Batch Disbursal Instruction (Disbursement Escrow)
    Trustee->>Escrow1: Authorize Outward NEFT/RTGS to Borrower Bank Account
    Escrow1->>Borrower: Credit Net Disbursal (Sanctioned Principal minus Fee)
    Escrow1-->>Platform: UTR Confirmation (e.g. ICICR5...)
    Platform->>Platform: Post Ledger Disbursal & Subledger Loan State

    Note over Borrower, Escrow2: Stage 3: Repayment Collection & Settling
    Borrower->>Escrow2: Monthly eNACH Auto-Debit (NPCI Clearing)
    Escrow2-->>Platform: Inward Credit Callback / Bank Statement Line
    Platform->>Platform: Match EMI Installment & Post Realized Collections
    Platform->>Trustee: Instruct Pro-Rata Distribution to Co-Funding Lenders
    Trustee->>Escrow2: Debit Collection Escrow to Lender Bank Accounts
    Escrow2->>Lender: Direct Credit of Principal & Interest Share
    Trustee->>Platform: Sweep Platform Facilitation Fee to Operating Account
```

---

## 2. Prohibition of Co-Mingling

In strict compliance with RBI directives:
- Funds received from borrowers in Escrow 2 (Collection Escrow) are NEVER transferred into Escrow 1 (Disbursement Escrow).
- Platform operational expenses, marketing fees, and payroll are NEVER paid out of either escrow account.
- Unallocated lender funds are returnable upon demand within statutory clearing timelines without exit penalties.
