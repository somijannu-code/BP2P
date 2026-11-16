# Phase 2 Decision Register: Product, Legal & Architectural Invariants

**Document Reference:** `docs/product-spec/phase-2/PHASE_2_DECISION_REGISTER.md`  
**Classification:** Corporate Governance, Architecture Decisions & Audit Trail  
**Governing Standard:** RBI (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025 (`RBI/DOR/2025-26/370`)  
**Status Baseline:** Phase 2 Completion  

---

## 1. Decision Status Overview

This register maintains the authoritative record of all architectural, product, and regulatory determinations made during Phase 2, explicitly isolating **Resolved Invariants** from items that remain **Decision Pending** for executive management or legal counsel.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       DECISION STATUS DASHBOARD                             │
├────────────────────────────────────────┬────────────────────────────────────┤
│ Total Decisions Registered             │ 12 Decisions                       │
│ Status: RESOLVED ARCHITECTURAL INVARIANT│ 9 Decisions                        │
│ Status: DECISION PENDING (Board / Legal)│ 3 Decisions                        │
└────────────────────────────────────────┴────────────────────────────────────┘
```

---

## 2. Master Decision Register

| Decision ID | Domain | Topic | Status | Selected Option / Invariant | Open Action / Required Ratification | Decision Maker |
|:---:|:---|:---|:---:|:---|:---|:---:|
| **DEC-001** | Corporate | Operating Model (Model A vs B vs C) | **DECISION PENDING** | Architecture decoupled to support either Model A (Own NBFC) or Model B (LSP to licensed partner) via config. | Board of Directors / Promoters must select corporate vehicle. | Board of Directors |
| **DEC-002** | Financial | Money Representation & Calculation | **RESOLVED INVARIANT** | **64-bit Integer Minor Units (Paise)**; zero standard floating-point types (`Number` / `REAL`). | None. Enforced across all future schemas and APIs. | Principal Software Architect |
| **DEC-003** | Financial | Ledger Architecture & Core Banking | **RESOLVED INVARIANT** | **Dual-System Architecture**: Apache Fineract 1.10+ as immutable double-entry general ledger; PostgreSQL operational gateway. | None. Established in ADR-005 and ADR-006. | Senior Financial Architect |
| **DEC-004** | Fiduciary | Escrow Fund Routing | **RESOLVED INVARIANT** | **Dual Escrow Architecture**: Escrow 1 (Lenders) and Escrow 2 (Borrowers) operated by Bank Trustee. Zero balance sheet commingling. | None. Enforced by RBI Master Directions 2025. | Head of Banking Operations |
| **DEC-005** | Product | Elimination of FMPP / Blind Auto-Invest| **RESOLVED INVARIANT** | **Complete Abolition of Legacy FMPP**. Replaced by transparent rule-governed recommendation baskets. | None. Enforced by RBI August 2024 / November 2025 rules. | Principal Fintech Product Architect |
| **DEC-006** | Regulatory | Statutory Lender Limits | **RESOLVED INVARIANT** | ₹50,00,000 aggregate platform cap; mandatory CA Net Worth Certificate ($\ge ₹50L$) for investments $> ₹10,00,000$. | Legal counsel to confirm validity period of CA certificate. | Senior Regulatory Analyst |
| **DEC-007** | Regulatory | Statutory Single Borrower Limit | **RESOLVED INVARIANT** | Maximum ₹50,00,000 paise (₹50,000) exposure by a single lender to a single borrower. | None. Statutory clear line. | Senior Regulatory Analyst |
| **DEC-008** | Security | Identity & Aadhaar Compliance | **RESOLVED INVARIANT** | **Aadhaar Masking**: Store only last 4 digits (`XXXX-XXXX-1234`) and UIDAI reference token. Zero 12-digit storage. | None. Statutory mandate under Aadhaar Act Sec 29. | Chief Information Security Officer |
| **DEC-009** | Legal | Basket Approval vs Individual Click | **DECISION PENDING** | UI supports itemized diversification basket approval; pending legal counsel written opinion. | Legal Counsel formal memo required on Section 9(1). | Senior Financial Services Counsel |
| **DEC-010** | Database | Authoritative Operational Store | **RESOLVED INVARIANT** | **PostgreSQL 16 Enterprise** with synchronous multi-AZ WAL replication and row-level security. SQLite fully deprecated. | None. Established in ADR-004. | Principal Software Architect |
| **DEC-011** | Integration | Repayment Presentation Rails | **RESOLVED INVARIANT** | NPCI eNACH + UPI AutoPay 2.0; daily presentation at 04:00 IST on due date. | Sponsor bank commercial agreement to be finalized. | Head of Banking Operations |
| **DEC-012** | Product | Cooling-Off Period Waiver Policy | **DECISION PENDING** | Default 72-hour cooling-off window enforced; legal review required on emergency borrower waiver. | Legal Counsel formal memo required on Digital Lending rules. | Principal Product Architect / Legal |

---

## 3. Governance Protocol for Pending Decisions

1. **Board Review of DEC-001:** The Corporate Operating Model determination must be recorded in Board Minutes prior to Phase 3 infrastructure provisioning.
2. **Legal Opinion on DEC-009 & DEC-012:** External financial services counsel must issue a formal memorandum resolving the interpretation of basket approvals and cooling-off waivers before Phase 4 matching engine development.
3. **Change Control:** Any proposed modification to a `RESOLVED INVARIANT` requires unanimous written sign-off from the Principal Architect, Chief Risk Officer, and Chief Compliance Officer.
