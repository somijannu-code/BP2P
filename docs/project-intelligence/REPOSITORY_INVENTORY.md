# Repository Inventory

**Snapshot:** `phase-56.4/environment-enablement` @ `8b98c9a`, 2026-12-05

## 1. Git state

| Item | Value |
|---|---|
| Current branch | `phase-56.4/environment-enablement` (also GitHub default branch per 56.7 report) |
| HEAD | `8b98c9a` docs(phase56.7): publish Phase 56.7 verification reports |
| Previous code commit | `4a7522d` fix(phase56.7): admin KYC SQL, CI workflow_dispatch, dev audit fixes |
| Commits | 142 (first: `0457f0a` 2026-11-16 "initial commit of P2P lending platform baseline") |
| Local branches | ~80 `phase-*` branches + `main`; only the current branch is on `origin` |
| Ahead/behind origin | 0 / 0 |
| Uncommitted tracked change | `M lendenclub_p2p.db` (SQLite prototype DB, binary; **do not touch**) |
| Untracked | 11 root `PHASE_22…32_*` infra reports, 10 `bankscart-*.zip` report archives |
| Secrets | `.env.local` present, gitignored (`.env*.local`). Contains DB/Redis URLs and app secrets (values not inspected) |

## 2. Top-level layout

| Path | Purpose |
|---|---|
| `src/app/` | Next.js App Router: pages (`/admin`, `/borrower`, `/lender`, `/agreements`, `/`) and `api/` |
| `src/app/api/` | 158 route handlers (146 under `v1/`, 12 legacy non-versioned) |
| `src/lib/` | Domain services (~140 files; largest: `marketplace/service.ts` 78 KB, `servicing/repayment-service.ts` 68 KB) |
| `src/db/` | `client.ts` (pg/PGlite manager), `migrate.ts` (SHA-256 checksummed, forward-only), `migrations/001–039` |
| `src/config/environment.ts` | `getAppConfig`, `isProduction/isStaging` (APP_ENV → NODE_ENV fallback) |
| `src/middleware.ts` | CORS, CSRF, body cap, security headers |
| `src/components/`, `src/context/` | UI. `context/P2PContext.tsx` = legacy prototype state client |
| `tests/` | ~110 test files, aggregated by `tests/run-all-tests.ts` |
| `scripts/` | Staging up/down/seed, backup-restore verifiers, screenshot capture, `ops/` |
| `infrastructure/` | `docker/` (compose, nginx, postgres, redis), `oci-prod/` Terraform, `nginx/`, `systemd/` SLO timer, `monitoring/` alerts, `proxy/` |
| `docs/` | 616 files: `audit/`, `product-spec/phase-2/`, `architecture/phase-2/`, `implementation/phase-3…56.7/`, `reports/`, `phase-9…15/`, `security/`, `operations/` |
| Root `PHASE_*.md` | 123 phase reports (19 → 56) |
| Root `*.zip` | 10 report archives (largest ~24 MB / 803 files: full docs snapshot) |
| `.staging-pg16-data*`, `.staging-backups`, `.staging-certs` | Local staging DB data/certs (gitignored) |
| `lendenclub_p2p.db` | Legacy SQLite prototype database (tracked) |

## 3. Database migrations (`src/db/migrations`)

| # | Migration | Main tables |
|---|---|---|
| 001 | core_schema | participants, identity_records, bank_accounts, lender/borrower_profiles, loans, loan_allocations, lender_approvals |
| 002 | financial_ledger | escrow_accounts, ledger_accounts, journal_entries, journal_lines, reconciliation_reports |
| 003 | p2p_subledger_and_outbox | repayment_schedules, repayments, idempotency_keys, transactional_outbox, audit_events |
| 004 | marketplace_and_underwriting | underwriting_rule_sets/evaluations, marketplace_listings, lender_consent_records |
| 005 | institutional_integrations_and_escrow | escrow_transfer_requests, loan_agreements, collection_mandates, payment_webhooks, fineract_* |
| 006 | loan_servicing_delinquency_and_collections | loan_servicing_*, collection_cases, settlement_quotes, closure_records |
| 007 | customer_onboarding_kyc_aml_and_compliance | customer_onboarding_applications, kyc_documents, aml_screening_requests, **compliance_cases**, consent, grievance |
| 008–014 | regulatory accuracy / RBI registration / DPDP consent / legal references | retention policies, rbi_registration_records, consent legal basis history |
| 015 | staging_auth_and_sessions | auth_users, auth_sessions, auth_recovery_tokens, auth_audit_events |
| 016–018 | notifications, providers telemetry, audit immutability | notification_delivery_logs, oidc_auth_transactions, provider_health_telemetry |
| 019 | customer_identity_and_onboarding_foundation | auth_email_verification_tokens, **onboarding_progress** |
| 020 | kyc_and_bank_verification_foundation | verification_cases, verification_review_events |
| 021 | borrower_underwriting_and_credit_assessment | underwriting_policy_versions, borrower_financial_profiles, underwriting_applications/assessments |
| 022, 024 | aggregate cap hardening | (constraints/functions) |
| 023 | borrower_loan_request_lifecycle | borrower_loan_requests, loan_request_lifecycle_events |
| 025 | marketplace listing & discovery | (alters marketplace_listings) |
| 026 | lender_commitment_workflow | lender_commitments, lender_commitment_lifecycle_events |
| 027 | CA net-worth certification | ca_certification_verification_cases |
| 028 | loan_formation_readiness | loan_formation_readiness_evaluations/audit_events |
| 029–030 | participant due diligence & eligibility + immutability | participant_eligibility_policies/decisions/audit_events |
| 031 | loan agreements & pre-disbursement | p2p_loan_agreements, _versions, _lender_participations, _acceptances, _readiness_evaluations, _audit_events |
| 032–036 | P2P repayment servicing, chronology, evidence authenticity | p2p_repayment_schedules/installments, p2p_simulated_payment_*, p2p_servicing_*, p2p_reconciliation_*, p2p_chronology_* |
| 037 | admin operations portal | admin_operational_notes, compliance_task_register, platform_system_config |
| 038 | DPDP privacy requests | dpdp_data_subject_requests |
| 039 | durable servicing evidence | p2p_servicing_evidence_objects |

## 4. API route groups (158 handlers)

- **Legacy (SQLite / stubs):** `borrower/apply`, `escrow/deposit`, `escrow/withdraw`, `kyc/verify`, `marketplace/fund`, `pin`, `state`, `role/switch`, `simulate/monthly-cycle`, `fmpp/invest` (403), `health`, `ready`
- **v1/auth:** login, logout, register, recovery, revoke, session, oidc/{login,callback,logout}, admin/assign-role
- **v1/onboarding:** register, verify-email, resend-verification, consents, profile, progress, applications, borrower, lender, kyc/verify, verification/{pan,bank,ckyc,consent,overview,retry,review}
- **v1/underwriting:** profile, applications, assess, review, evaluate/[id]
- **v1/borrower:** applications(/[id](/submit)), dashboard, documents, offers, profile
- **v1/loan-requests:** list/create, [id], eligibility, [id]/{submit,review,withdraw,resubmit,respond-info,events,readiness}
- **v1/marketplace:** listings(/[id](/pause|resume|withdraw|borrower-identity)), listings/eligibility, auto-invest (403), pools (403)
- **v1/lender:** commitments(/preview|exposure|[id]|[id]/confirm|[id]/withdraw), dashboard, documents, investments (+ commit/preview: deprecated 403), limits, profile
- **v1/operations:** ca-certifications(/[id]/maker-review|checker-decision|revoke), loan-formation/evaluations(/[id]/maker-review|checker-decision|revoke)
- **v1/loan-formation:** readiness/[id]
- **v1/agreements:** list, [id], [id]/{accept,publish,readiness,reject,revise}
- **v1/servicing:** loans(/[id]/repayments|settlement|close), schedules(/generate|[id]), payments/simulate, payments/[id]/reverse, delinquency/evaluate, collections, notes, evidence(/[uuid]), reconciliation(/run|cases|cases/[id]/review|verify-evidence|chronology-resolve), borrower/lender/operations dashboards
- **v1/admin:** analytics, audit-logs, borrowers(/[id]), lenders(/[id]), compliance-centre, compliance/cases(/[id]/decision), compliance/metrics, config, documents, grievances, integrations, kyc, loan-operations, marketplace(/[id], listings/pending, listings/[id]/review), marketplace-oversight, me, operations/stats, overview, privacy, servicing, staff, tasks(/[id]), underwriting
- **v1/other:** notifications (+ webhook, HMAC), compliance/grievances, privacy/requests

## 5. Tests and scripts

| Command | What it does | Class | Notes |
|---|---|---|---|
| `npm test` | `npx tsx tests/run-all-tests.ts` | Unit + integration on in-process PGlite / mocks | **`tsx` not in devDependencies.** Requires on-the-fly npx download |
| `npm run test:phase3/5` | ts-node CJS runner | — | **Broken:** TS5095 (`moduleResolution: bundler` incompatible with `module: commonjs`) |
| `npm run lint` | eslint src | Static | 0 errors / 13 warnings |
| `npx tsc --noEmit` | type-check | Static | PASS |
| `npm run build` | next build --webpack | Static / build | Writes `.next/` |
| `tests/phase-15.2.2/real-postgres-concurrency.test.ts` | Needs live PG via `DATABASE_URL` | Database | Not in master runner |
| `scripts/verify-*`, `staging-*.sh`, `deploy-staging.sh` | Staging / infra verification | Infrastructure / production-sensitive | Do not run without authorization |
| Terraform `infrastructure/oci-prod` | OCI production IaC | Production-sensitive | **Never apply/destroy** (not authorized) |

## 6. Infrastructure files

- `infrastructure/oci-prod/{main,variables,outputs}.tf`, `.terraform.lock.hcl`, `terraform.tfvars.example`. Header states isolation from `crm-server`. `.terraform/` provider cache is present locally and ignored. No state file is committed.
- `docker-compose.staging.yml`, `infrastructure/docker/*` (PG16, Redis 7.2, nginx, Fineract)
- `infrastructure/systemd/bankscart-slo-monitor.{service,timer}`, `infrastructure/monitoring/bankscart-alerts.json`

## 7. Documentation and report locations

- `docs/audit/`, `docs/product-spec/phase-2/` (34 spec docs), `docs/architecture/phase-2/`
- `docs/implementation/phase-3 … phase-8.1.1`, `phase-56.1 … phase-56.7`
- `docs/reports/` (Phase 22–26 closure reports), `docs/phase-9 … phase-15/`
- Root `PHASE_19 … PHASE_56_*.md` (123 files)
- `browser_evidence/`, `docs/frontend-audit/screenshots`, various `*/evidence/` folders
- **No regulatory evidence documents** (CoR, NOF certificate, trustee agreement, board approvals, CIC agreements) exist anywhere in the repo.
