# Phased Implementation Roadmap & Engineering Plan

**Audit Date:** November 2026  
**Scope:** Complete Enterprise P2P Lending Platform  
**Classification:** Strategic Engineering Execution Plan  
**Target Architecture:** Next.js 14 + Node.js Gateway + Apache Fineract Core Banking + PostgreSQL 16 + Redis

---

## 1. Roadmap Architecture & Risk-Ranked Phases

To build an enterprise-grade, RBI-compliant Indian P2P lending platform, the work is structured into six discrete, risk-ranked phases. Each phase builds upon immutable invariants established in prior phases.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 1: ENVIRONMENT SETUP, SKILLS & COMPREHENSIVE AUDIT [COMPLETED]       │
│ - Git safety baseline, third-party skills installation, CodeRabbit audit.   │
│ - 25-dimension architectural, security, and regulatory audit.               │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│ PHASE 2: DATABASE MIGRATION & CORE BANKING INTEGRATION                     │
│ - PostgreSQL 16 schema with integer minor units (paise).                   │
│ - Apache Fineract 1.10+ deployment & double-entry ledger configuration.     │
│ - Amortization & reducing-balance interest engine integration.             │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│ PHASE 3: IDENTITY, VERIFICATION & RBI COMPLIANCE ENGINE                    │
│ - Aadhaar eKYC (Digilocker / Masked Aadhaar) & NSDL PAN verification.       │
│ - Bank Account validation (Penny Drop + Name Matching).                    │
│ - Hard statutory limits (₹50K borrower cap, ₹50L aggregate lender cap).     │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│ PHASE 4: P2P MATCHING ENGINE & DUAL-ESCROW RAILS                           │
│ - Real-time micro-slicing engine with Redlock concurrency.                 │
│ - Trustee Escrow 1 (Lender) and Escrow 2 (Borrower) state machines.        │
│ - UPI / NetBanking collection and disbursement integration.                │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│ PHASE 5: LOAN SERVICING, ESIGN & RECOVERY MANAGEMENT                       │
│ - Aadhaar OTP eSign workflow (Digio/Leegality) with legal audit trail.     │
│ - eNACH / UPI AutoPay mandate presentation & automated EMI clearing.       │
│ - Delinquency bucketing (SMA-0 to NPA), penal interest & collection CRM.   │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼──────────────────────────────────────┐
│ PHASE 6: INSTITUTIONAL ADMIN, CIC REPORTING & PRODUCTION HARDENING         │
│ - Credit Bureau batch export engine (CIBIL, Experian, CRIF High Mark).     │
│ - RBI COSMOS statutory reporting & compliance audit dashboards.            │
│ - VAPT penetration testing, rate-limiting, and end-to-end load testing.    │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Detailed Phase Breakdowns

### PHASE 2 — Database Migration & Core Banking Integration
- **Risk Level:** CRITICAL (Financial Foundation)
- **Primary Objectives:**
  1. Replace SQLite prototype with production PostgreSQL 16 database.
  2. Implement strict integer currency schema (all monetary values stored as `BIGINT` paise).
  3. Spin up Apache Fineract 1.10+ backend connected to PostgreSQL.
  4. Configure Fineract P2P loan products (reducing balance monthly amortization, grace periods, penalty rules).
  5. Establish double-entry chart of accounts in Fineract general ledger.
  6. Refactor Next.js database adapter to communicate with PostgreSQL and Fineract REST client.
- **Verification Gate:** Zero floating-point rounding errors across 10,000 synthetic loan calculations; balanced trial balance in Fineract.

---

### PHASE 3 — Identity, Verification & RBI Compliance Engine
- **Risk Level:** CRITICAL (Statutory & Fraud Risk)
- **Primary Objectives:**
  1. **Aadhaar eKYC Integration:** Implement Digilocker XML flow; enforce Aadhaar masking (store only last 4 digits `XXXX-XXXX-1234` and UIDAI reference token).
  2. **PAN Verification:** Direct NSDL API integration validating PAN status and legal name matching against Aadhaar.
  3. **Bank Account Validation:** Penny-drop verification ensuring account holder name matches KYC records.
  4. **RBI Exposure Rules Engine:**
     - Enforce ₹50,000 single lender-to-borrower exposure cap.
     - Enforce ₹10,00,000 CA Net Worth certificate checkpoint.
     - Enforce ₹50,00,000 aggregate platform investment ceiling.
     - Enforce ₹10,00,000 aggregate borrower limit across all P2P platforms.
- **Verification Gate:** 100% of non-compliant transactions rejected with deterministic error codes.

---

### PHASE 4 — P2P Matching Engine & Dual-Escrow Payment Rails
- **Risk Level:** HIGH (Financial Operations & Concurrency)
- **Primary Objectives:**
  1. **Fractional Micro-Slicing Matcher:** Algorithmic engine that fragments lender capital into ₹500–₹1,000 micro-investments across diversified borrower risk grades.
  2. **Distributed Concurrency Control:** Redis Redlock preventing race conditions or double-allocations during loan funding.
  3. **Dual-Escrow State Machine:** Model Trustee Escrow 1 (Inflow/Disbursement) and Escrow 2 (Collection/Repayment) with strict realization-based accounting.
  4. **Payment Gateway Adapters:** Implement webhook-driven payment confirmation with mandatory `X-Idempotency-Key` tracking.
- **Verification Gate:** Zero double-debits or over-funding under simulated concurrent load (100 simultaneous investment requests for the same loan).

---

### PHASE 5 — Loan Servicing, eSign & Collections Management
- **Risk Level:** MEDIUM-HIGH (Operational Servicing)
- **Primary Objectives:**
  1. **Aadhaar OTP eSign:** Automated generation of Key Fact Statement (KFS) and Loan Agreement PDF; integration with Digio/Leegality for legally binding eSign under the IT Act 2000.
  2. **Mandate Registration:** Register NPCI eNACH or UPI AutoPay 2.0 mandates upon loan acceptance.
  3. **Automated EMI Presentation:** Daily automated batch jobs presenting EMI debits at T-0.
  4. **Collections CRM & Delinquency Tracking:** Automated categorization into DPD buckets (1–30 days SMA-0, 31–60 days SMA-1, 61–90 days SMA-2, 90+ days NPA) with penal interest calculation.
- **Verification Gate:** Automated generation of tamper-evident eSigned loan packs and flawless repayment schedule generation.

---

### PHASE 6 — Institutional Admin, CIC Reporting & Production Hardening
- **Risk Level:** MEDIUM (Institutional Readiness)
- **Primary Objectives:**
  1. **Credit Bureau Reporting:** Scheduled workers generating TUDF format files for monthly submission to CIBIL, Experian, Equifax, and CRIF High Mark.
  2. **RBI COSMOS Return Generator:** Automated extraction of quarterly regulatory reporting metrics.
  3. **Security Hardening & VAPT:** Comprehensive penetration testing, strict Content Security Policy, rate-limiting enforcement, and DevSecOps automated scanning.
  4. **High Availability & Disaster Recovery:** Multi-AZ database failover testing and automated backup verification.
- **Verification Gate:** Passing clean VAPT audit and verified production disaster recovery rehearsal.

---

## 3. Concrete Starting Checklist for Phase 2

When Phase 2 is authorized, the execution sequence will be:
1. [ ] Install and initialize PostgreSQL 16 on local development port `5432`.
2. [ ] Write initial PostgreSQL DDL migration in `src/db/migrations/001_initial_schema.sql` utilizing `BIGINT` paise.
3. [ ] Configure Apache Fineract database connection strings and start Fineract backend via Gradle.
4. [ ] Create tenant database `fineract_tenants` and default tenant `fineract_default`.
5. [ ] Define P2P General Ledger Chart of Accounts via Fineract API.
6. [ ] Seed Fineract loan products with exact reducing-balance interest formulas.
7. [ ] Build typed TypeScript REST client for Apache Fineract API (`src/lib/fineract-client.ts`).
8. [ ] Execute smoke test verifying a complete loan lifecycle in Fineract from loan application to disbursement and EMI repayment.
