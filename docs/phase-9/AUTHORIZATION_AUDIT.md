# Comprehensive Authorization & RBAC Audit

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Scope:** Server-Side Authorization, Multi-Tenant Isolation, Maker-Checker Dual Control & BOLA Protection  
**Date:** 2026-11-17  
**Standard:** OWASP API Security Top 10 (API1: BOLA, API5: BFLA) & RBI IT Governance Framework  

---

## 1. Authorization Architecture & Invariants

All access control is enforced at the server-side API and database boundary (`src/lib/auth/rbac.ts`), strictly independent of frontend UI state or button visibility.

### Non-Negotiable Authorization Principles:
1. **Default Deny / Fail-Closed:** Missing or unverified credentials resolve to `ANONYMOUS` (`isAuthenticated: false`), rejecting access with HTTP 401.
2. **Object-Level Tenant Isolation (Anti-BOLA):** Borrowers and Lenders can only view, mutate, or download their own records. Cross-tenant access is rejected with `TENANT_ACCESS_DENIED` (HTTP 403).
3. **Dual-Control Maker-Checker Separation:** Sensitive operational actions (credit underwriting, loan publication, delinquency settlement waiver) require two distinct individuals. A maker cannot act as checker on their own action (`MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`).
4. **Operations vs Compliance Segregation:** Operations personnel cannot access statutory AML SAR filings, Grievance Ombudsman files, or sanctions source configurations. Compliance personnel cannot approve loan disbursements.
5. **Collections Personnel Mutation Barrier:** Collections recovery personnel have read-only access to DPD queues and cannot alter financial ledger balances or trigger loan write-offs.

---

## 2. Platform Role Definitions & Permissions Matrix

| Role Identifier | Description & Authority | Permitted Endpoints / Operations | Prohibited Operations |
| :--- | :--- | :--- | :--- |
| `ANONYMOUS` | Unauthenticated public visitor | Public discovery (`/`), platform info, regulatory disclosure | All authenticated APIs, wallet, profile, loan data |
| `BORROWER` | Onboarded retail borrower | Application submission, view owned loan, repayment schedules | Admin APIs, marketplace funding, other borrowers' data |
| `LENDER` | Onboarded retail/HNI lender | Marketplace inspection, explicit loan funding, owned servicing | Direct loan creation, auto-invest sweeps, admin tasks |
| `OPERATIONS_MAKER` | Junior credit underwriter | Create loan evaluation, submit manual review task | Final loan listing approval, settlement waiver check |
| `OPERATIONS_CHECKER`| Senior credit risk officer | Review & approve maker evaluations, publish loan listings | Self-approving evaluations where makerId === checkerId |
| `COLLECTIONS` | Recovery & field agent | View DPD aging queues, log borrower contact attempt | Ledger mutations, balance adjustments, waivers |
| `COMPLIANCE` / `GRO`| Head of Compliance & Ombudsman | AML sanctions screening, SAR filings, grievance resolution | Financial disbursements, loan origination |
| `ADMIN` / `SYSTEM` | Core infrastructure & cron | Dual-escrow reconciliation, outbox processing, audit logs | Prohibited auto-invest execution |

---

## 3. Comprehensive Endpoint Audit Matrix

| Route Path | HTTP Method | Authorized Roles | Tenant Check (BOLA) | Maker-Checker Gate | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/pin` | POST | All (Session Lock/Unlock) | IP/Session Key | N/A (Rate limited) | VERIFIED |
| `/api/fmpp/invest` | POST | **NONE (Permanently Blocked)** | N/A | Prohibited by RBI | VERIFIED (403) |
| `/api/v1/onboarding/applications` | GET/POST | `BORROWER`, `LENDER`, `OPERATIONS` | Scoped by userId | N/A | VERIFIED |
| `/api/v1/onboarding/kyc/verify` | POST | `BORROWER`, `LENDER`, `OPERATIONS` | Scoped by userId | N/A | VERIFIED |
| `/api/v1/marketplace/listings` | GET | `LENDER`, `OPERATIONS`, `ADMIN` | Publicly masked listings | N/A | VERIFIED |
| `/api/v1/lender/investments/commit` | POST | `LENDER` | Scoped by lenderId | Affirmative approval | VERIFIED |
| `/api/v1/borrower/applications/[id]`| GET | `BORROWER` (Owner), `OPERATIONS` | `requireBorrowerOwnership` | N/A | VERIFIED |
| `/api/v1/underwriting/evaluate/[id]`| POST | `OPERATIONS_MAKER`, `OPERATIONS` | N/A | Maker recorded | VERIFIED |
| `/api/v1/admin/tasks/[id]` | POST | `OPERATIONS_CHECKER`, `ADMIN` | N/A | `assertMakerCheckerSeparation` | VERIFIED |
| `/api/v1/servicing/loans/[id]` | GET | `BORROWER` (Owner), `OPERATIONS` | `requireBorrowerOwnership` | N/A | VERIFIED |
| `/api/v1/servicing/loans/[id]/repayments` | POST | `BORROWER`, `OPERATIONS`, `ADMIN` | `assertFinancialMutation` | N/A (Collections blocked)| VERIFIED |
| `/api/v1/servicing/loans/[id]/settlement` | POST | `OPERATIONS_CHECKER`, `ADMIN` | N/A | Dual-control waiver gate | VERIFIED |
| `/api/v1/servicing/loans/[id]/close` | POST | `OPERATIONS`, `ADMIN` | N/A | Balance must equal 0 | VERIFIED |
| `/api/v1/servicing/reconciliation` | GET/POST | `OPERATIONS`, `ADMIN`, `SYSTEM` | N/A | Dual-escrow validation | VERIFIED |
| `/api/v1/admin/compliance/cases` | GET/POST | `COMPLIANCE`, `GRO`, `ADMIN` | N/A | Compliance boundary | VERIFIED |
| `/api/v1/admin/compliance/metrics` | GET | `COMPLIANCE`, `GRO`, `ADMIN` | N/A | Compliance boundary | VERIFIED |
| `/api/v1/compliance/grievances` | GET/POST | `COMPLIANCE`, `GRO`, `ADMIN` | N/A | Ombudsman segregation | VERIFIED |

---

## 4. Automated Test Verification Coverage

The automated test suite in `tests/phase9-security-and-authorization.test.ts` validates:
1. **Anonymous Rejection:** Unauthenticated calls to protected routes return HTTP 401 `AUTHENTICATION_REQUIRED`.
2. **Cross-Tenant BOLA Isolation:** Borrower `1` requesting loan details for Borrower `2` receives HTTP 403 `TENANT_ACCESS_DENIED`.
3. **Maker-Checker Enforcement:** Underwriting Checker with `checkerId === makerId` fails with HTTP 403 `MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`.
4. **Collections Separation:** Collections role attempting repayment allocation or write-off receives HTTP 403 `Fair Practices Separation Violation`.
5. **Rate Limiting Protection:** 5 consecutive failed PIN attempts trigger HTTP 429 `RATE_LIMIT_LOCKED` with a 15-minute lockout.
6. **Auto-Invest Absolute Prohibition:** Any call to `/api/fmpp/invest` returns HTTP 403 `FMPP_AUTO_INVEST_PROHIBITED`.
