# Master Project Overview — Bankscart P2P Lending Platform

Updated 22 Dec 2026 · HEAD `3f3e2a1` · branch `phase-57/integrity-closure` · repo `somijannu-code/BP2P`.

## Purpose
An RBI NBFC-P2P marketplace for India. Borrowers apply; Bankscart verifies and underwrites; approved loans are listed; **lenders choose each loan themselves (Model A)**; funds move only through trustee-run escrow (T+1). Today it runs **only in sandbox**: no real money, no live bureau or CIC, no registration with RBI yet. Production readiness: **NO-GO** (regulatory prerequisites, see the gap register).

## Technology stack (verified from `package.json`)
- Next.js 16.5 (App Router, built with `--webpack`), React 18.3, TypeScript 5.6, Tailwind 3.4, Node 22.
- PostgreSQL: Neon PG 18 for the sandbox database; PGlite (`@electric-sql/pglite`) in tests; `pg` driver; 66 SQL migrations (`src/db/migrations`, MigrationRunner with SHA-256 checksums).
- Redis (Upstash / `ioredis`) for rate limits and sessions, with an in-memory fallback.
- `pdfkit` 0.21.0 + Geist fonts (OFL) for PDFs.
- External: Deepvue (PAN Basic, penny drop, DigiLocker, selfie/face match, workflows, device intelligence) — code live, blocked by IP allow-list; email provider (Resend / HTTPS) when configured. Everything financial is sandbox-simulated.

## Architecture
- `src/app/**` — pages for public, `/borrower`, `/lender`, `/admin` (staff) and `/help`, `/portfolio-performance`; API under `src/app/api/v1/**` (218 route files, 316 methods).
- `src/middleware.ts` — nonce CSP, CSRF (double-submit header), session checks, security headers.
- `src/lib/**` — services by domain (43 folders): auth/rbac, onboarding, kyc, underwriting, loan-request, marketplace, lender-commitment, loan-formation, agreements, funding, disbursement, escrow, accounting, collections, servicing, notifications, reporting, documents, security, compliance, jobs, i18n, pricing, ui.
- Auth: password + staff TOTP MFA; tracked server sessions; roles BORROWER, LENDER and staff roles (ADMIN, OPERATIONS, OPERATIONS_MAKER, OPERATIONS_CHECKER, UNDERWRITER, COMPLIANCE, FINANCE_OPERATOR, COLLECTIONS, KYC_OFFICER, GRO, AUDITOR). Maker ≠ checker enforced in services and the database.
- Money: integer paise; balanced, immutable journals; idempotency keys on writes; row locks on money transitions.

## Lending lifecycle (all working end to end in sandbox)
Register → email verify → onboarding (PAN, bank, DigiLocker Aadhaar, selfie) → KYC decision (auto or maker-checker case) → loan request with declarations, EMI day → underwriting maker-checker → listing maker-checker publish (14-day funding window, extendable once) → lender browses, previews and commits (caps checked) → fully funded → loan formation maker-checker → agreement with **Key Fact Statement** acknowledgement, signed by borrower and each lender → funding call → lender pay-in → disbursement approve/execute (sandbox rail) → EMI schedule → borrower pays → payouts to lenders (T+1) → delinquency, reminders, NPA, write-off (maker-checker) → closure maker-checker → no-dues certificate. 3-day cooling-off exit with maker-checker settlement. Unfilled listings expire daily.

## Customer features
Borrower: application timeline, KFS, loans, schedule, statement (CSV/PDF), interest-paid summary, Pay EMI, payoff quote, NOC (PDF), notifications, Hindi. Lender: marketplace with filters and banded borrower insights (no PII), exposure box, orders, My loans (active/closed, DPD, NPA, write-off loss/recovery), statements (CSV), interest certificate (PDF), agreements, Hindi. Public: help centre, monthly portfolio performance (NPA by age, losses, T+1).

## Quality state (22 Dec)
Full regression 4,158 assertions / 0 failed (8 shards); tsc and ESLint clean; build OK (69 pages, 90 prerendered); npm audit 0 (prod and full); route authorisation matrix test green; GitHub Actions CI runs and passed on earlier commits of this branch (latest commits not yet pushed/checked).
