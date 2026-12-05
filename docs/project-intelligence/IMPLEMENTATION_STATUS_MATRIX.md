# Implementation Status Matrix

**Status rules applied**

- **IMPLEMENTED_AND_VERIFIED:** re-verified in this pass (2026-12-05), by execution or a decisive source/schema check.
- **IMPLEMENTED_UNVERIFIED:** code exists and a Phase 56.6/56.7 report claims a live-HTTP PASS today, but this pass didn't re-execute it. Report evidence ranks below code and execution, so these stay unverified.
- **PARTIALLY_IMPLEMENTED / BLOCKED / NOT_TESTED / NOT_IMPLEMENTED:** as defined in the onboarding brief.

This pass ran static checks only. The live UAT needs Neon, Upstash and `next start` with `.env.local`; it wasn't run, to avoid writing to the cloud database without authorisation.

| Feature | Source files | Database evidence | Tests | Status | Evidence | Remaining work |
|---|---|---|---|---|---|---|
| Registration + TOTP MFA login | `api/v1/onboarding/register`, `api/v1/auth/*`, `lib/auth/staging-auth-service.ts`, `totp.ts` | 015 `auth_users`, `auth_sessions` | phase-13 staging-auth, phase-12.1.1 adversarial-auth | IMPLEMENTED_UNVERIFIED | 56.6 UAT: register 201, TOTP login 200 | Re-run under CI once fixed |
| Session revocation, CSRF, CORS, headers | `middleware.ts`, `lib/auth/session.ts`, `csrf.ts` | 015 | phase-13, phase-15 | IMPLEMENTED_UNVERIFIED | Code reviewed: CSRF only applies when a session cookie is present (see gap register) | Cover cookie-less mutations on legacy routes |
| Rate limiting / brute force | `lib/security/rate-limiter.ts` (Redis) | — | phase-28 | IMPLEMENTED_UNVERIFIED | Reported | — |
| OIDC SSO | `lib/auth/oidc-adapter.ts`, `api/v1/auth/oidc/*` | 016 `oidc_auth_transactions` | phase-13.2 | PARTIALLY_IMPLEMENTED | No real IdP configured | Provider onboarding |
| DPDP consent capture | `lib/consent/manager.ts`, `api/v1/onboarding/consents` | 007, 010–014 | phase-7.2.2/7.2.3 | IMPLEMENTED_UNVERIFIED | 56.6: six purposes → 200 | — |
| PAN / bank / CKYC verification | `lib/kyc/verification-service.ts`, `adapters/*`, `providers/sandbox-*` | 020 `verification_cases`, `verification_review_events` | phase-18.x | IMPLEMENTED_UNVERIFIED (sandbox providers only) | 56.6: PAN, bank, CKYC → 200 | Real providers (`LIVE_PAN/CKYCR=false`) |
| Aadhaar / OKYC | `lib/kyc/adapters/aadhaar-adapter.ts` | — | phase-13.1 | PARTIALLY_IMPLEMENTED | Adapter only; `LIVE_AADHAAR_KYC_ENABLED=false` | Legal basis and provider |
| Admin KYC queue (maker-checker view) | `api/v1/admin/kyc/route.ts` | 020 | No automated test for the GET query | IMPLEMENTED_AND_VERIFIED (schema alignment) / HTTP re-run NOT_TESTED this pass | Source check: lateral joins on `verification_review_events.actor_user_id/reason/action_type` match migration 020. 56.7 reports HTTP 401/403/200 | Add regression test; `maker_user_id` falls back to `vc.reviewer_user_id`, which may be the checker (display ambiguity) |
| Borrower onboarding → KYC_VERIFIED | `lib/onboarding/borrower.ts` | 007 `customer_onboarding_applications` | phase-17 | IMPLEMENTED_UNVERIFIED | Auto-promotes to `KYC_VERIFIED` (borrower.ts:204–215) | Confirm whether auto-promotion without a human checker is policy-acceptable |
| **Lender onboarding → KYC_VERIFIED** | `lib/onboarding/lender.ts`, `lib/compliance/maker-checker.ts`, `api/v1/admin/compliance/cases*` | 007 `compliance_cases`, 001 `identity_records` | phase-24 (unit) | **PARTIALLY_IMPLEMENTED** | Lender stops at `KYC_REVIEW_REQUIRED`. The only promotion path is the compliance-case checker decision, but **no code inserts `compliance_cases`**. **No code inserts `identity_records`** (eligibility reads DOB from it) | Create case on KYC_REVIEW_REQUIRED; write identity record (DOB) during onboarding; reconcile `onboarding_progress` vs `customer_onboarding_applications` |
| Underwriting / risk assessment | `lib/underwriting/*` | 021 | phase-19.x | IMPLEMENTED_UNVERIFIED | 56.6: profile, assess → 200 | Policy is PROVISIONAL |
| Statutory caps (₹10L borrower, ₹50L lender, ₹50K per pair, 36 months) | `lender-commitment/exposure-service.ts`, `loan-request/service.ts`, `onboarding/lender.ts` | 022, 024 | phase-19.2.1, phase-20.1.1 | IMPLEMENTED_UNVERIFIED | Reported; cross-platform figures are self-declared | CIC-backed cross-platform verification |
| Loan request lifecycle + maker-checker | `lib/loan-request/service.ts`, `api/v1/loan-requests/**` | 023 | phase-20.x | IMPLEMENTED_UNVERIFIED | 56.6: draft 201 → submit → maker → checker 200 | — |
| Listing create / publish (maker-checker) | `lib/marketplace/service.ts`, `api/v1/marketplace/listings/**`, `admin/marketplace/listings/**` | 004, 025 | phase-21.x | IMPLEMENTED_UNVERIFIED | 56.6: create 201 (after `risk_category` fix `280c6f1`), publish → ACTIVE | — |
| Manual listing discovery (Model A) | `api/v1/marketplace/listings` | 025 | phase-21.1 | IMPLEMENTED_UNVERIFIED | 56.6: discovery 200 | — |
| Model A prohibition of auto-invest / pools / FMPP (v1 API) | `api/fmpp/invest`, `v1/marketplace/{auto-invest,pools}`, `v1/lender/investments/commit` | — | phase-21.1, phase-22 | IMPLEMENTED_AND_VERIFIED | Source check: all return a static 403 | — |
| Model A prohibition (legacy layer) | `api/marketplace/fund`, `components/lender/FmppView.tsx`, `context/P2PContext.tsx` | SQLite | none | **PARTIALLY_IMPLEMENTED** | Legacy direct-funding route is live and unauthenticated | Decommission the legacy layer |
| Manual lender commitment | `lib/lender-commitment/service.ts`, `api/v1/lender/commitments` | 026 | phase-22.x (unit) | **NOT_TESTED** (end-to-end); BLOCKED by the lender-KYC gap above | 56.7: gate fails closed (`KYC_REVIEW_REQUIRED`, `RULE-LND-AGE`) | Fix the lender KYC path, then run sandbox UAT |
| Commitment confirm / withdraw | `api/v1/lender/commitments/[id]/{confirm,withdraw}` | 026 | phase-22.x (unit) | NOT_TESTED | Depends on the commitment | Same |
| Funding threshold / loan formation readiness | `lib/loan-formation/*`, `api/v1/operations/loan-formation/**` | 028 | phase-23.x | IMPLEMENTED_UNVERIFIED (unit only) | No live UAT | Needs commitments first |
| CA net-worth certification (lender >₹10L) | `lib/compliance/ca-certification-service.ts`, `api/v1/operations/ca-certifications/**` | 027 | phase-22.1 | IMPLEMENTED_UNVERIFIED | Reported | — |
| Participant eligibility policy engine | `lib/compliance/eligibility/*` | 029, 030 | phase-24, 24.1 | IMPLEMENTED_UNVERIFIED | Fail-closed on provisional policy in production | Board-approved policy version |
| Loan agreements / acceptance / eSign | `lib/agreements/*`, `lib/esign/*` | 031 | phase-25.x | PARTIALLY_IMPLEMENTED | eSign sandbox only (`LIVE_ESIGN=false`) | Licensed eSign ASP |
| Escrow / disbursement | `lib/escrow/*` | 002, 005 | escrow.test | BLOCKED | Sandbox provider; `LIVE_ESCROW/DISBURSEMENT=false`; no trustee agreement | Trustee and bank contracts |
| Repayment schedules / servicing / delinquency | `lib/servicing/*`, `api/v1/servicing/**` | 032–036, 039 | phase-26 (278 KB test) | IMPLEMENTED_UNVERIFIED (simulated payments only) | Reported | Live collections blocked |
| eNACH / collections | `lib/repayment/*` | 005 | repayment.test | BLOCKED | `LIVE_COLLECTIONS=false`; sandbox | NPCI / sponsor bank |
| CIC reporting / bureau pull | `servicing` CIC calendar | — | phase-26.1.3.x | BLOCKED | `LIVE_BUREAU_PULL/REGULATORY_REPORTING=false`; no CIC membership | CIC agreements |
| Fineract posting | `lib/fineract/*` | 005 | fineract tests | BLOCKED | `FINERACT_SIMULATION_MODE`; `LIVE_FINERACT_POSTING=false` | Fineract instance and sign-off |
| Double-entry ledger / subledger | `lib/financial/*` | 002, 003 | ledger/subledger/money tests | IMPLEMENTED_UNVERIFIED | 56.6 restore parity reported a ₹15,00,000 ledger balance | — |
| Idempotency / outbox | `lib/infra/idempotency.ts`, `outbox.ts` | 003 | infra/idempotency.test | IMPLEMENTED_UNVERIFIED | Reported | — |
| Audit logging / immutability | `lib/admin/audit-logger.ts`, migrations 018, 030 | 003, 015, 018 | phase-24.1 | IMPLEMENTED_UNVERIFIED | 56.6: audit logs 200 | — |
| Admin portal (overview, staff, tasks, grievances, privacy, etc.) | `api/v1/admin/**`, `app/admin/**` | 037 | phase-21-admin | IMPLEMENTED_UNVERIFIED | 56.6: compliance centre 200, RBAC 403 | — |
| DPDP data-subject requests / retention | `lib/security/privacy-governance.ts`, `retention-engine.ts` | 038 | phase-24-privacy | IMPLEMENTED_UNVERIFIED | Reported | — |
| Notifications (email / SMS) | `lib/notifications/provider.ts`, webhook (HMAC) | 016 | phase-13.2 | PARTIALLY_IMPLEMENTED | No real provider credentials | Provider contracts |
| Backup / DR (Neon) | `lib/infra/cloud-backup.ts`, `dr-orchestrator.ts` | — | phase-28/29 | IMPLEMENTED_UNVERIFIED | 56.6 reports Neon `pg_dump` → AES-256-GCM → restore parity | Scheduled job; WORM bucket not provisioned |
| Regulatory evidence registry | `lib/compliance/regulatory-evidence-registry.ts` | — | phase56 tests | IMPLEMENTED_AND_VERIFIED (code) | 21 categories default `PENDING_INSPECTION`; no evidence files in repo | Owner must supply documents |
| OCI production infrastructure | `infrastructure/oci-prod/*.tf` | — | `terraform validate` (56.4, reported) | NOT_IMPLEMENTED (not provisioned) | No state; apply not authorised | Owner authorisation |
| GitHub Actions CI | `.github/workflows/ci.yml` | — | — | **BLOCKED (repo defect)** | Python YAML parse: `mapping values are not allowed here`, line 30, col 21 | Quote step names; re-push |
| Static quality gates | whole repo | — | tsc, eslint | IMPLEMENTED_AND_VERIFIED | Executed 2026-12-05 ~15:18 IST: tsc exit 0; eslint exit 0, 0 errors, 13 warnings | — |
| Regression suite (2,239 assertions) | `tests/run-all-tests.ts` | PGlite | all | NOT_TESTED (this pass) | `npx tsx` needs an undeclared download; 56.7 reports 2,239/2,239 | Add `tsx` to devDependencies |
| Production build (89 pages) | — | — | `npm run build` | NOT_TESTED (this pass) | Not run (writes `.next/`; Linux VM vs. macOS native binaries); 56.7 reports 89/89 | Run in CI |
| Legacy SQLite prototype (wallet, PIN, state) | `lib/db.ts`, `api/{escrow,marketplace/fund,borrower/apply,kyc/verify,pin,state,simulate}`, `context/P2PContext.tsx` | `lendenclub_p2p.db` | none | Should be decommissioned | Live, mostly unauthenticated, floating-point money, wallet model | Remove or hard-disable outside dev |
