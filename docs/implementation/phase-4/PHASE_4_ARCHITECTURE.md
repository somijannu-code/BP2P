# Phase 4 Architecture & System Context
**Project:** Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 4 — Loan Origination, Underwriting & Manual P2P Marketplace (Model A)  
**Standard:** RBI Master Directions – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2017 (as amended)

---

## 1. System Overview

Phase 4 operationalizes the borrower origination, credit underwriting, and manual marketplace mechanisms of the platform under **Model A (Manual Marketplace Listing & Explicit Selection)**.

Under Model A:
- **Zero Algorithmic Sweeping:** No auto-invest routines or blind pooling.
- **Explicit Lender Selection:** Lenders independently discover individual loan listings and make an explicit investment decision.
- **Affirmative Consent:** Every investment commitment requires an explicit affirmative declaration acknowledging uncollateralized risk and single-borrower statutory limits.
- **Pre-Disbursement Ledger Freeze:** Funds are securely allocated in the double-entry escrow subledger, with zero live bank payouts occurring in Phase 4.

---

## 2. C4 System Context & Architecture Diagram

```mermaid
flowchart TD
    subgraph Borrowers
        B[Individual Borrower]
    end

    subgraph Lenders
        L[Individual / Institutional Lender]
    end

    subgraph Operations
        OPS[Operations & Risk Committee]
    end

    subgraph PlatformCore ["LenDenClub Core Banking & P2P Platform"]
        UI[Next.js 14 Institutional Web Client]
        API[Secure Next.js API Gateway /api/v1/]
        
        subgraph Services ["Domain Services Layer"]
            BAS[BorrowerApplicationService]
            UE[UnderwritingEngine]
            LPS[LoanPricingService]
            MS[MarketplaceService]
            SLS[P2PSubledgerService]
        end

        subgraph Infra ["Storage & Concurrency Infrastructure"]
            PG[(PostgreSQL 16 Cluster / PGlite WASM)]
            RL[(Redis Distributed Mutex / Redlock)]
        end
    end

    subgraph CoreBankingEngine ["Core Banking Engine"]
        AF[Apache Fineract 1.x Core Ledger]
    end

    B -->|Draft & Submit Application| UI
    L -->|Browse Listings & Commit| UI
    OPS -->|Maker-Checker & Publish| UI

    UI -->|HTTPS / REST| API
    API --> BAS
    API --> UE
    API --> LPS
    API --> MS
    
    MS -->|Lock Listing| RL
    MS -->|Allocate Slice| SLS
    BAS -->|Persist Drafts| PG
    UE -->|Record Evaluations| PG
    SLS -->|Atomic Double-Entry| PG
    SLS -.->|Phase 5 Integration| AF
```

---

## 3. Boundary & Invariants

| Boundary | Invariant | Enforcement Mechanism |
| :--- | :--- | :--- |
| **Borrower Cap** | Aggregate borrowing across P2P platforms $\le ₹50,000$ | Checked in `BorrowerApplicationService.createDraftApplication` and DB CHECK constraint. |
| **Lender Exposure** | Single lender to single borrower $\le ₹50,000$ | Enforced in `P2PSubledgerService` and DB UNIQUE constraint `uq_loan_lender_allocation`. |
| **Aggregate Lender Cap** | Standard: ₹10,00,000; Certified: ₹50,00,000 | Enforced in `lender_profiles.has_valid_ca_net_worth_cert`. |
| **Marketplace Allocation** | Zero over-funding ($\sum \text{Slices} = \text{Target Principal}$) | Dual-fence: Redis distributed mutex + PostgreSQL `FOR UPDATE` transaction. |
| **Phase 4 Isolation** | Strictly ZERO live disbursements / bank releases | Database check ensures zero live disbursement journal entries execute in Phase 4. |

---

## 4. Key Subsystems

### 4.1 Borrower Loan Origination
- Multi-step wizard supporting draft persistence, resume, and real-time Key Fact Statement (KFS) calculations.
- Identity capture compliant with UIDAI Section 29 (raw Aadhaar numbers are never stored; only last 4 digits / VID).

### 4.2 Explainable Credit Underwriting Engine
- 1,000-point deterministic scorecard evaluated across 5 key dimensions:
  1. Credit Bureau Score (300 pts / 30%)
  2. Leverage & FOIR (250 pts / 25%)
  3. Cashflow & Banking (200 pts / 20%)
  4. Employment & Vintage (150 pts / 15%)
  5. Identity & Fraud Verification (100 pts / 10%)
- Hard regulatory knock-outs (`KO-REG-001`, `KO-REG-002`, `KO-BUR-001`, `KO-LEV-001`).
- Maker-checker operational queue for borderline applications (scores 600–699).

### 4.3 Manual P2P Marketplace (Model A)
- Operations-gated publishing with anonymized borrower identifier (`BL-XXXX`).
- Two-step explicit investment commitment flow (`previewInvestment` followed by `commitInvestmentWithConsent`).
- Mandatory affirmative consent recording with SHA-256 cryptographic audit trail.
