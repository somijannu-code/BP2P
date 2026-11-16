# INSTITUTIONAL OPERATIONS CONSOLE REDESIGN

**Platform:** LenDenClub Institutional Indian Peer-to-Peer Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** 6.1 — Independent Verification, Financial Corrections & Frontend Remediation  
**Operating Model:** Model A — Manual Marketplace & Explicit Lender Selection  
**Component:** `src/components/admin/InstitutionalOperationsLanding.tsx` & `/api/v1/admin/operations/stats`  
**Status:** **IMPLEMENTED, VERIFIED & PRODUCTION-BUILD VERIFIED**  

---

## 1. Executive Summary & Design Rationale

In Phase 6, the administrative interface lacked a unified, production-grade operational command center. Operational tasks (servicing account tracking, delinquency management, waterfall repayments, settlement approvals, and 5-way reconciliation) were fragmented across rudimentary prototype views.

In Phase 6.1, the engineering team executed a complete redesign and built the **Institutional Operations Landing Console** (`InstitutionalOperationsLanding.tsx`).

### Core Design Principles
1. **Live Database Grounding**: Replaced all hardcoded mock metrics with an authoritative, database-backed stats aggregation endpoint (`/api/v1/admin/operations/stats`).
2. **Unified 6-Pillar Workflow Architecture**: Organized operational functions into 6 specialized tabs matching institutional bank operations workflows.
3. **Interactive Financial Controls**: Embedded interactive repayment waterfall allocation, payoff quote generation, and real-time reconciliation triggers.
4. **Deep URL Deep-Linking**: Supported full state persistence via query parameters (`?tab=servicing`, `?tab=collections`, `?tab=recon`, etc.).
5. **Auditable Operational Actions**: Every administrative action records operator identity, timestamps, and reason codes.

---

## 2. Component Architecture & Data Flow

```
+--------------------------------------------------------------------------------------------------------+
|                                  InstitutionalOperationsLanding.tsx                                    |
+--------------------------------------------------------------------------------------------------------+
                                                    |
                                                    v
+--------------------------------------------------------------------------------------------------------+
|                            GET /api/v1/admin/operations/stats                                          |
|  - Real-time PostgreSQL count of active loans, outstanding principal, overdue dues, DPD buckets        |
|  - Active collection cases, pending/broken PTPs, 5-way reconciliation status, safety gates             |
+--------------------------------------------------------------------------------------------------------+
                                                    |
         +--------------------+---------------------+--------------------+--------------------+
         |                    |                     |                    |                    |
         v                    v                     v                    v                    v
  [1. Overview]        [2. Servicing]        [3. Collections]       [4. Recon]         [5. Settlement]
  - Portfolio KPIs     - Active Portfolio    - DPD Aging Matrix     - 5-Way Trigger    - Quote Calculator
  - Delinquency Bars   - EMI Schedule View   - 08:00-19:00 IST Log  - Discrepancy Log  - Waiver Ceiling
  - Safety Switches    - Interactive Alloc   - PTP Tracking Queue   - GL Journal Check - SHA-256 NOC Gen
```

---

## 3. Real Database-Backed Stats API (`/api/v1/admin/operations/stats`)

The stats endpoint executes dynamic SQL aggregations across active PostgreSQL tables:

```typescript
// Query metrics dynamically
const [loanStats, delinquencyStats, collectionsStats, reconStats] = await Promise.all([
  db.query(`
    SELECT 
      COUNT(*) AS total_loans,
      COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active_loans,
      COALESCE(SUM(outstanding_principal_paise), 0) AS total_outstanding_paise,
      COALESCE(SUM(total_amount_paise), 0) AS total_sanctioned_paise
    FROM loans
  `),
  db.query(`
    SELECT 
      COUNT(*) FILTER (WHERE current_dpd = 0) AS current_count,
      COUNT(*) FILTER (WHERE current_dpd BETWEEN 1 AND 30) AS sma_0_count,
      COUNT(*) FILTER (WHERE current_dpd BETWEEN 31 AND 60) AS sma_1_count,
      COUNT(*) FILTER (WHERE current_dpd BETWEEN 61 AND 90) AS sma_2_count,
      COUNT(*) FILTER (WHERE current_dpd > 90) AS npa_proxy_count,
      COALESCE(SUM(overdue_principal_paise + overdue_interest_paise), 0) AS total_overdue_paise
    FROM loan_servicing_accounts
  `),
  db.query(`
    SELECT 
      COUNT(*) AS total_cases,
      COUNT(*) FILTER (WHERE status = 'OPEN') AS open_cases,
      COUNT(*) FILTER (WHERE severity = 'HIGH' OR severity = 'LEGAL_NOTICE') AS critical_cases
    FROM collection_cases
  `),
  db.query(`
    SELECT 
      id, settlement_stage, discrepancies_detected, created_at
    FROM servicing_reconciliation_batches
    ORDER BY created_at DESC LIMIT 1
  `)
]);
```

---

## 4. Detailed Specification of the 6 Operational Workflows

### Tab 1: Operational Overview (`tab=overview`)
- **Key Performance Indicators**: Total Loans Disbursed, Active Servicing Portfolio, Overdue Principal & Interest, Unreconciled Batches.
- **Safety Gate Indicator**: Visual status cards for Sandbox Isolation Mode (`FINANCIAL_ENVIRONMENT=sandbox`), Model A Invariant Enforcement (Auto-invest blocked), and Zero-Balance Closure Policy.
- **System Health Monitor**: Live database latency and connection pool utilization.

### Tab 2: Loan Servicing & Waterfall Repayments (`tab=servicing`)
- **Active Loan Registry**: Searchable table displaying Loan ID, Borrower Name, Sanctioned Amount, Outstanding Balance, Interest Rate, and Current DPD.
- **Interactive Repayment Allocator**: An operator or customer service rep can enter a payment amount in Rupees/Paise and preview or submit the deterministic 4-leg waterfall allocation (Charges $\to$ Interest $\to$ Principal $\to$ Remainder).
- **Syndicate Pro-Rata Table**: Visual breakdown displaying how each co-lender receives their exact paise distribution.

### Tab 3: Delinquency & Fair Practices Collections (`tab=collections`)
- **DPD Aging Buckets**: Real-time bucket breakdown (`CURRENT`, `SMA_0` 1–30 DPD, `SMA_1` 31–60 DPD, `SMA_2` 61–90 DPD, and `NPA_PROXY` 90+ DPD).
- **Case Queue**: Open collection cases sorted by delinquency severity and amount overdue.
- **Debtor Contact Action Logger**: Form to record debtor communication with automated validation of the 08:00–19:00 IST window.
- **Promise-to-Pay (PTP) Monitor**: Queue of upcoming and broken payment commitments.

### Tab 4: 5-Way Financial Reconciliation (`tab=recon`)
- **Batch Execution Trigger**: One-click manual or scheduled trigger to execute the 5-way cross-check.
- **Leg Inspection**: Real-time visual comparison of Leg 1 (Receipts), Leg 2 (Allocations), Leg 3 (GL Journals), Leg 4 (Subledger), and Leg 5 (Outbox).
- **Discrepancy Resolution Queue**: Detail view of flagged anomalies with exact paise variance and remediation audit notes.

### Tab 5: Settlement & NOC Issuance (`tab=settlement`)
- **Payoff Quote Calculator**: Calculates principal balance, accrued interest, and enforces Model A waiver ceiling ($\le$ accrued interest/fees).
- **Quote Expiration Lock**: Visual countdown for the 7-day validity window.
- **NOC Issuance Terminal**: Emits tamper-evident SHA-256 certificate digest with green verification checkmark and Section 10A IT Act legal notice.

### Tab 6: Compliance & Safety Architecture (`tab=compliance`)
- **RBI NBFC-P2P Directions Matrix**: Checklist showing compliance with Master Directions (Model A, No Auto-Invest, Escrow Mechanism, FPC, Risk Disclosures).
- **Execution Gate Logs**: Verification log demonstrating that live payment gateway calls and live NACH debit presentations are blocked in sandbox mode.

---

## 5. UI/UX Design Standards Applied

- **Color Palette & Visual Tokens**: Deep slate backgrounds (`#0f172a`), crisp emerald accents for healthy metrics (`#10b981`), amber for warnings/SMA buckets (`#f59e0b`), and crimson for critical delinquency (`#ef4444`).
- **Typography**: Inter/Roboto tabular numbers (`font-mono`) for all monetary values to prevent character shifting during dynamic balance updates.
- **Accessibility & Contrast**: All text elements meet WCAG AAA contrast ratios ($\ge 7:1$ for body text and numbers).

---

## 6. Verification Status

- [x] **Next.js Production Build**: `npm run build` compiled `InstitutionalOperationsLanding.tsx` with zero TypeScript errors or bundle warnings.
- [x] **Live Server Integration**: Verified running on `http://localhost:3000` as the default landing route.
- [x] **Browser Screenshots Captured**:
  - `docs/implementation/phase-6.1/screenshots/01_operations_overview.png`
  - `docs/implementation/phase-6.1/screenshots/02_operations_repayment_queue.png`
  - `docs/implementation/phase-6.1/screenshots/03_collections_case_management.png`
  - `docs/implementation/phase-6.1/screenshots/04_delinquency_dashboard.png`
  - `docs/implementation/phase-6.1/screenshots/05_financial_reconciliation.png`
  - `docs/implementation/phase-6.1/screenshots/06_settlement_noc_screen.png`
