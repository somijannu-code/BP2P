# Phase 66 — UX & UI audit and implementation waves (11 Dec 2026)

Full report (Claude Docs): https://claude.ai/artifact/72bhsGPUPo5xoxYnFdCXyc
Audited at commit 1c28419 on the owner's local dev server (local PostgreSQL 16, sandbox accounts),
1280 px and 375 px, plus an API sweep of every borrower/lender/admin list endpoint and a code scan.

## Broken screens found
| Screen | Cause | Status |
|---|---|---|
| Borrower dashboard — HTTP 500 | Query read non-existent `participants` columns and `p2p_loan_agreements.contractual_maturity_date`; pending-agreement filter used statuses the DB never has | Fixed (wave 1) |
| Borrower profile — empty legal name | Screen read `legalName`, API sends `fullName` | Fixed (wave 1) |
| Admin Staff / Loan Operations / Disbursement Desk | Local DB missing migration 051 | Owner: apply 041–052 locally |

## Integrity issue found
`PUT /api/v1/borrower/profile` overwrote `identity_records.full_legal_name` with typed input (breaks ADR-001).
Fixed: legal name is never updated from customer input; the field is read-only on screen.

## Cross-cutting problems (code scan)
90 RBI paragraph references and 67 "Model A" mentions in customer copy · 44 raw `err.message` displays ·
288 indigo vs 151 brand-blue classes · 423 uses of 9–11 px text · 158 uppercase labels · repeated
sandbox/Model A banners · no chosen typeface · generic tab titles · lender/admin "Sign Out" not a button.

## Design direction — "the open ledger"
Ink #0E2A47 · Bankscart blue #026BC5 (only action colour; indigo removed) · Paper #F6F8FB · Rule #D8E0EA ·
Credit green #1D7A4E · Caution amber #A65F00 · Debit red #B42318. One family: Anek Latin (Ek Type),
self-hosted via npm, ₹ glyph + tabular figures; body 15 px, nothing under 12 px; sentence case.
One slim sandbox ribbon in every shell replaces page banners; rules move to a collapsed panel.

## Waves
1. Fix what is broken (dashboard, profile name, legal-name integrity, customer-safe errors) — **done**.
2. Design system: tokens, font, shared components.
3. App shells: grouped navigation, sandbox ribbon, accessible sign-out, tab titles.
4. Screens by role: copy, empty states, banners, admin SQL captions, KYC codes.
5. Public site and sign-in.

## Wave 1 changes
- `api/v1/borrower/dashboard`: real-schema query; verified name; no fabricated phone; correct pending-agreement statuses; plain-language next-step copy.
- `api/v1/borrower/profile` PUT: ignores `fullName` (ADR-001). `borrower/profile` page: name mapped and read-only.
- `lib/http/safe-error.ts`: 500 responses keep coded app errors, hide internal text, log it with a reference (borrower/lender auth helpers + 11 routes).
- `lib/ui/friendly-error.ts`: 37 screens show plain, actionable messages instead of raw error text.
- Tests: Phase 19.1 UX-66.1/66.2; new Phase 66 suite (10). Regression 132 suites, 3,474 assertions, 0 failed; tsc, ESLint clean; build 88/88.
