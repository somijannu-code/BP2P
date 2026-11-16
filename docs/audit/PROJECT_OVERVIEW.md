# Project Overview — Indian Peer-to-Peer (P2P) Lending Platform
## Phase 1 Technical Audit & Architectural Baseline

---

### 1. Executive Summary & Domain Scope

This project represents the development of an enterprise-grade, institutional-quality **Indian Peer-to-Peer (P2P) Lending Platform**. The platform is designed to operate under the regulatory framework established by the **Reserve Bank of India (RBI)** pursuant to the **Master Directions – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2017** (incorporating all updates and amendments through 2025).

Unlike conventional Loan Management Systems (LMS) or Balance-Sheet Non-Banking Financial Companies (NBFCs), an NBFC-P2P platform acts strictly as an **intermediary**. It connects retail and institutional lenders with credit-assessed retail and MSME borrowers. The platform:
* **Never lends from its own balance sheet.**
* **Never assumes credit risk or provides credit enhancement/guarantees.**
* **Never holds customer capital in proprietary digital wallets.**
* **Channels 100% of capital through an independent Bank Trustee Escrow mechanism.**

---

### 2. Platform Persona Architecture

The platform serves two primary retail participants and an institutional supervisory layer:

```mermaid
flowchart TD
    subgraph Personas["Platform Participants"]
        Lender["Retail & Institutional Lender<br/>• Capital provider<br/>• Risk bearer<br/>• FMPP auto-diversifier<br/>• Manual marketplace co-funder"]
        Borrower["Retail & MSME Borrower<br/>• Capital seeker<br/>• KYC & Underwriting subject<br/>• eNACH auto-debit payer<br/>• Contractual debtor"]
        Admin["Compliance & Operations Admin<br/>• Underwriting auditor<br/>• Delinquency manager<br/>• Escrow reconciler<br/>• RBI regulatory reporter"]
    end

    subgraph TrustBoundary["Regulatory Escrow Trust Boundary"]
        Escrow["Bank Trustee Escrow Mechanism<br/>(ICICI Trustee Services Limited)<br/>• Escrow 1: Lender Pooling<br/>• Escrow 2: Borrower Repayment"]
    end

    Lender <-->|Deposit / Returns| Escrow
    Borrower <-->|Disbursal / EMI| Escrow
    Admin -.->|Audit & Oversight Only| Escrow
```

---

### 3. High-Level Target Functional Modules

The end-state Indian P2P Lending Platform encompasses 13 core operational systems:

1. **Lender Application & Investor Dashboard:** Real-time portfolio tracking, Net Realized IRR, returns compounding, account statements, and tax reporting (TDS / Form 26AS).
2. **Borrower Application & Onboarding Wizard:** Frictionless digital loan origination, purpose selection, tenure customization, reducing-balance EMI estimation.
3. **Loan Marketplace:** Transparent borrower catalog with CIBIL TransUnion risk grading (A+ to D), funding progress bars, and fractional co-funding capabilities.
4. **Credit Assessment & Underwriting:** Automated rule engine incorporating CIBIL score checks, debt-to-income (DTI) computation, and banking transaction parsing.
5. **Automated Matching Engine (FMPP):** Fractional Marginal Peer Pool algorithm that automatically distributes lender deposits into ₹200–₹500 micro-shares across 250+ vetted loans to mitigate individual default risk.
6. **Loan Documentation & eSign:** Automated generation of Key Fact Statements (KFS), Sanction Letters, and digital execution via Aadhaar e-Sign under the Indian Contract Act, 1872.
7. **Trustee Escrow Integration:** Dual-escrow pass-through banking rails ensuring platform balance-sheet segregation.
8. **Financial Ledger & Reconciliation:** Double-entry accounting system with immutable journal entries, idempotent operations, and automated trial balances.
9. **Loan Servicing & EMI Processing:** Scheduled recurring collections, reducing-balance interest recalculation, and proportional lender remittances.
10. **Collections & Recovery Management:** Automated reminders, grace period management, penalty calculation, and ethical field collection protocols compliant with RBI Fair Practices Code.
11. **Institutional Admin Portal:** Maker-checker authorization workflows, portfolio delinquency aging analysis, and system parameter controls.
12. **RBI Compliance & Regulatory Reporting:** Automated generation of quarterly/monthly statutory returns, capital adequacy tracking, and exposure cap monitoring.
13. **Analytics & Operational Intelligence:** Cohort default analysis, loan loss provisioning forecasting, and vintage analysis.

---

### 4. Phase 1 Audit Objectives & Boundary Constraints

The purpose of **Phase 1** is strictly analytical and foundational:
* Audit all available existing workspaces, repositories, database schemas, and API implementations.
* Evaluate third-party engineering skills, agent frameworks, and plugin ecosystems.
* Establish permanent, non-negotiable financial engineering and regulatory rules in `AGENTS.md`.
* Deliver an exhaustive 13-document technical audit identifying exactly what works, what is mocked, and what requires architectural redesign.
* **No lending features, financial calculation rewrites, database migrations, or live external integrations are executed during Phase 1.**
