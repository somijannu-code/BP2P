# Phase 9 Baseline & Change Control Record

**Project:** LenDenClub Institutional Indian P2P Lending Platform (`lendenclub-p2p-platform`)  
**Parent Phase:** Phase 8.2 — Complete Frontend Design Audit, Design System & Platform-Wide UI Alignment  
**Current Phase:** Phase 9 — Pre-Production Readiness, Security Hardening & Operational Governance  
**Timestamp:** 2026-11-17T12:52:00+05:30  
**Environment:** Google Antigravity Local Development Sandbox  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection (RBI NBFC-P2P Directions, 2025 Paragraph 34 & Paragraph 46)

---

## 1. Baseline Git & Repository State

- **Branch:** `phase-9/pre-production-security-governance` (branched from `phase-8.2/frontend-design-audit-and-alignment`)
- **Baseline HEAD Commit:** `815165ab933509b74629a5d2e1f8beb4bf05b06c`
- **Commit Message:** `feat(theme): implement institutional light theme as strict default with dynamic toggle`
- **Working Tree Status:** Clean (`nothing to commit, working tree clean`)
- **Git User Config:** Committer Gaurav Rajpoot (`apple@192.168.1.12`)

---

## 2. Baseline Database Migrations

The repository contains 12 sequential SQL migrations in `src/db/migrations/`, verified and applied via `MigrationRunner`:

| Migration File | Description & Purpose | Status |
| :--- | :--- | :--- |
| `001_core_schema.sql` | Core participant profiles, loans, allocations, approvals, sessions | Verified |
| `002_financial_ledger.sql` | Double-entry GL accounts, journal entries, journal lines, balance triggers | Verified |
| `003_p2p_subledger_and_outbox.sql` | P2P subledger exposure tracking, idempotency keys, transactional outbox | Verified |
| `004_marketplace_and_underwriting.sql` | Credit rules, automated evaluations, manual reviews, marketplace listings | Verified |
| `005_institutional_integrations_and_escrow.sql` | Escrow accounts, trustee webhooks, eNACH mandates, Fineract GL mapping | Verified |
| `006_loan_servicing_delinquency_and_collections.sql` | DPD aging buckets, recovery tasks, NPA classification, settlement waivers | Verified |
| `007_customer_onboarding_kyc_aml_and_compliance.sql` | Onboarding applications, KYC verifications, AML/PEP scans, SAR filings | Verified |
| `008_regulatory_accuracy_and_compliance_remediation.sql` | Retention clocks (PMLA/RBI), masked Aadhaar schema, CoR execution gates | Verified |
| `009_rbi_registration_and_regulatory_governance.sql` | Grievance redressal tables, statutory exposure checks, regulatory source register | Verified |
| `010_dpdp_consent_legal_correction.sql` | DPDP phased commencement, Section 6(4)–(6) withdrawal tracking, Section 6(9) manager | Verified |
| `011_consent_legal_basis_and_erasure_accuracy.sql` | Purpose-by-purpose legal basis schema, DPDP §12(2) & §12(3) erasure engine | Verified |
| `012_rbi_cicra_incometax_legal_reference_corrections.sql` | Statutory citation fixes: RBI Para 23(3), CICRA §20, IT Act 2025 §262, Para 46 | Verified |

---

## 3. Environment Variable Registry (Names Only — Zero Secrets)

Documented in `infrastructure/docker/.env.example`:

- `NODE_ENV`
- `PORT`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `POSTGRES_HOST`
- `POSTGRES_PORT`
- `POSTGRES_DB`
- `DATABASE_URL`
- `FINERACT_DB_HOST`
- `FINERACT_DB_PORT`
- `FINERACT_DB_NAME`
- `FINERACT_TENANTS_DB`
- `REDIS_HOST`
- `REDIS_PORT`
- `REDIS_PASSWORD`
- `REDIS_URL`
- `FINERACT_API_URL`
- `FINERACT_TENANT_ID`
- `FINERACT_USER`
- `FINERACT_PASSWORD`
- `JWT_SECRET`
- `ENCRYPTION_MASTER_KEY`
- `BLIND_INDEX_SALT`
- `FINANCIAL_ENVIRONMENT` (Hardcoded to `'sandbox'` in code)
- `IS_RBI_REGISTRATION_GRANTED` (Hardcoded to `false` in code)

---

## 4. Current Test & Build Baseline Commands

- **Unit & Integration Tests:** `npm run test` -> `npx tsx tests/run-all-tests.ts`
- **TypeScript Static Verification:** `npx tsc --noEmit`
- **Next.js Production Build:** `npm run build` -> `next build`
- **Lint Check:** `npm run lint` -> `next lint`

### Baseline Execution Output Summary:
1. `npm run test`: **1,036 assertions passed, 0 failed** across 33 test suites in 7.7s.
2. `npx tsc --noEmit`: **0 errors**, clean exit code 0.
3. `npm run build`: Compiled successfully across all **25 routes** (static and server-rendered dynamic routes).

---

## 5. Current Application Architecture

- **Framework:** Next.js 14.2.15 (React 18.3.1, App Router, TypeScript 5.6.3, Tailwind CSS 3.4.14).
- **Core Banking / Double-Entry GL Integration:** Apache Fineract 1.10 integration adapter with dual escrow banking rails.
- **Ledger Storage:** SQLite prototype (`better-sqlite3`) for sandbox/in-memory unit and integration tests; PostgreSQL 16 schema adapter (`src/lib/db.ts` and `infrastructure/docker/postgres`) for containerized deployment.
- **Financial Math Engine:** Strict integer minor-unit arithmetic (paise) with half-even round-off and remainder absorption.
- **Safety & Execution Gates:**
  - `RegulatoryExecutionGate.isRbiRegistrationGranted() === false`
  - `FinancialExecutionGate.isRbiRegistrationGranted() === false`
  - `FINANCIAL_ENVIRONMENT === 'sandbox'`
  - Live banking operations fail-closed with HTTP 403 / `REGULATORY_GATE_BLOCKED`.
- **Model A Manual Marketplace:** Strict manual matching under Paragraph 34; auto-invest route `/api/fmpp/invest` permanently blocked with HTTP 403 `FMPP_AUTO_INVEST_PROHIBITED`.

---

## 6. Known Risks & Pre-Production Gaps Identified for Phase 9 Remediation

1. **Authentication & Session Boundaries:**
   - Client session currently relies on sandbox PIN lock (`1234`) and local context state; pre-production requires hardened JWT/session tokens, server-side RBAC verification, rate-limiting on sensitive endpoints, and explicit session invalidation.
2. **Secrets & Environment Validation:**
   - Root lacks `.env` startup validation; missing fail-closed bootstrap validator that halts the server if critical crypto keys or DB credentials are unset or weak.
3. **Database Security & Recovery:**
   - Production PostgreSQL requires least-privilege role separation (app role vs migration role), immutable ledger triggers, and a proven, repeatable backup/restore verification pipeline.
4. **Observability & Incident Readiness:**
   - Structured JSON logging with request correlation IDs (`x-request-id`), health/readiness probe routes (`/api/health`, `/api/ready`), and CERT-In 6-hour reporting procedures must be formally codified and tested.
5. **Release Blockers Register:**
   - Must formalize a comprehensive, unyielding blocker register covering RBI CoR, NOF ₹2 Cr, dual-escrow trustee agreements, and live provider onboarding before any production release.
