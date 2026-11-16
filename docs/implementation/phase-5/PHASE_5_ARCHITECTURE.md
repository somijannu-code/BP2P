# Phase 5 System Architecture & Integration Blueprint

**Project:** LenDenClub Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** 5 (Institutional Integrations, Escrow Architecture, eSign, Repayments & Frontend Redesign)  
**Operating Model:** Model A — Manual Marketplace Listing & Explicit Selection  
**Integration Strategy:** Option C — Sandbox-first integrations + production-ready provider adapters + strict live-transaction gates  

---

## 1. Architectural Overview

Phase 5 transitions the platform from local prototype modeling to an institutional integration foundation interfacing with four critical banking and regulatory subsystems:

1. **Trustee Dual Escrow:** ICICI Trusteeship Services Limited (Disbursement & Collection Escrows under RBI NBFC-P2P Directions §9).
2. **Digital Loan Agreements & eSign:** NeSL / Aadhaar OTP eSign execution under Information Technology Act, 2000 §10A.
3. **Repayment Collections & Mandates:** NPCI eNACH & UPI Autopay mandate registration and reducing-balance EMI presentation.
4. **Core Banking Synchronization:** Apache Fineract 1.10 General Ledger mirroring via transactional outbox consumer.
5. **Central Financial Execution Gate:** Fail-closed security perimeter blocking live money movements in non-production environments.

```mermaid
flowchart TD
    subgraph ClientLayer["Frontend & Client Interfaces"]
        LenderUI["Lender Dashboard & Manual Marketplace"]
        BorrowerUI["Borrower Application Wizard"]
        AdminUI["Operations & Integration Admin Console"]
    end

    subgraph SecurityGate["Central Financial Execution Gate"]
        Gate["FinancialExecutionGate (Fail-Closed)"]
    end

    subgraph CorePlatform["LenDenClub Core Platform (Node.js/Next.js)"]
        MarketplaceEngine["Manual Marketplace Engine (Model A)"]
        UnderwritingEngine["Credit Risk & Underwriting Rule Engine"]
        LedgerService["Double-Entry Financial Ledger (Paise)"]
        SubledgerService["Participant Subledger"]
        ScheduleService["Repayment Schedule Service"]
        OutboxQueue["Transactional Outbox Queue"]
    end

    subgraph Adapters["Integration Adapters (Sandbox First)"]
        EscrowAdapter["SandboxEscrowProvider (ICICI Trusteeship)"]
        ESignAdapter["SandboxESignProvider (NeSL / Aadhaar OTP)"]
        CollectionAdapter["SandboxCollectionProvider (NPCI eNACH)"]
        FineractAdapter["FineractSyncService (Apache Fineract 1.10)"]
    end

    subgraph ExternalSystems["External Institutional Systems"]
        TrusteeBank["ICICI Bank Escrow Accounts"]
        NeSLPlatform["NeSL Digital Document Engine"]
        NPCINACH["NPCI NACH Clearing House"]
        FineractServer["Apache Fineract Core Banking GL"]
    end

    ClientLayer --> SecurityGate
    SecurityGate --> CorePlatform
    CorePlatform --> Adapters
    Adapters -.-> ExternalSystems
```

---

## 2. Key Architectural Invariants

### 2.1 Paise Currency Precision
- All monetary values are strictly represented as 64-bit BigInt integer paise ($1 \text{ INR} = 100 \text{ paise}$).
- Floating-point calculations are strictly prohibited in financial paths to prevent fractional rounding drift.

### 2.2 Model A Non-Pooled Architecture
- Platform maintains zero balance-sheet risk and zero internal customer platform wallets.
- Every loan commitment requires affirmative affirmative selection by an authorized lender.
- Fractional Marginal Peer Pool (FMPP) and automated blind pooling are completely deactivated.

### 2.3 Double-Entry Ledger Mirroring
- Every institutional transaction (disbursement, repayment collection, fee sweep) emits balanced journal entries where $\sum \text{Debits} \equiv \sum \text{Credits}$.
- Outbox events asynchronously mirror these balanced entries into Apache Fineract General Ledger accounts.
