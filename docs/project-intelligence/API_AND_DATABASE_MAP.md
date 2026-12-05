# API and Database Map

**Authorization legend**

- `RBAC`: `RBACGuard.extractAuth` / `requireAuthenticated` / `assert*Authority` (`lib/auth/rbac.ts`).
- `ADMIN:<PERM>`: `AdminRbacService.authorize(req, PERM)` (`lib/admin/admin-rbac.ts`).
- `LenderAuth`: `lib/lender/lender-auth.ts`.
- `CSRF+`: an explicit `requireCsrfForCookieMutation` call in the handler, in addition to middleware.

Authorization was derived by grepping each `route.ts` on 2026-12-05. A route marked RBAC may still do its own role checks inside the handler. This map records the entry guard only.

## 1. Lending lifecycle, stage by stage

| # | Stage | Route(s) | Entry guard | Service | Tables | Tests |
|---|---|---|---|---|---|---|
| 1 | Borrower / lender registration | `POST /api/v1/onboarding/register`, `/auth/register` | Public (CSRF-exempt) | `lib/auth/staging-auth-service.ts`, `lib/onboarding/onboarding-service.ts` | `auth_users`, `participants`, `onboarding_progress` | phase-17, phase-13 |
| 2 | Email verification | `/onboarding/verify-email`, `/resend-verification` | Public / RBAC | `lib/onboarding/email-verification.ts` | `auth_email_verification_tokens` | phase-17.1 |
| 3 | MFA / login / session | `/auth/login`, `/auth/session`, `/auth/logout`, `/auth/revoke`, `/auth/recovery` | Public → RBAC | `staging-auth-service.ts`, `totp.ts`, `session.ts` | `auth_sessions`, `auth_audit_events`, `auth_recovery_tokens` | phase-12.1.1, phase-13 |
| 4 | Consent | `/onboarding/consents`, `/onboarding/verification/consent` | RBAC + `assertParticipantAuthority` | `lib/consent/manager.ts` | `consent_purposes`, `customer_consent_records` | phase-7.2.x |
| 5 | KYC: PAN / bank / CKYC | `/onboarding/verification/{pan,bank,ckyc,overview,retry}` | RBAC | `lib/kyc/verification-service.ts` + sandbox providers | `verification_cases`, `verification_review_events`, `onboarding_progress` | phase-18.x |
| 6 | KYC maker-checker (verification cases) | `/onboarding/verification/review`, `/admin/kyc` | RBAC (segregation enforced in service) / `ADMIN:VIEW_KYC_QUEUE`, `ASSIGN_KYC_CASE` | `VerificationService.submitMakerReview/submitCheckerDecision` | `verification_cases`, `verification_review_events` | phase-18.1 |
| 7 | Borrower onboarding application | `/onboarding/borrower`, `/onboarding/applications` | RBAC + `assertParticipantAuthority('BORROWER')` | `lib/onboarding/borrower.ts`, `lifecycle.ts` | `customer_onboarding_applications` (auto → `KYC_VERIFIED`) | phase-17 |
| 8 | Underwriting | `/underwriting/{profile,applications,assess,review,evaluate/[id]}`, `/admin/underwriting` | RBAC / ADMIN | `lib/underwriting/service.ts`, `rule-engine.ts`, `affordability.ts` | `underwriting_policy_versions`, `borrower_financial_profiles`, `borrower_income_sources`, `borrower_liabilities`, `underwriting_applications`, `underwriting_assessments`, `underwriting_review_events` | phase-19.x |
| 9 | Loan request (draft → submit → maker → checker) | `/loan-requests`, `/loan-requests/[id]/{submit,review,withdraw,resubmit,respond-info,events,readiness}`, `/loan-requests/eligibility` | RBAC + CSRF+ on mutations | `lib/loan-request/service.ts` | `borrower_loan_requests`, `loan_request_lifecycle_events` | phase-20.x |
| 10 | Listing creation / publication | `POST /marketplace/listings`, `/marketplace/listings/[id]/{pause,resume,withdraw}`, `/admin/marketplace/listings/pending`, `/admin/marketplace/listings/[id]/review` | RBAC / ADMIN | `lib/marketplace/service.ts` | `marketplace_listings`, `listing_state_history` | phase-21.x |
| 11 | Lender onboarding | `/onboarding/lender` | RBAC + `assertParticipantAuthority('LENDER')` | `lib/onboarding/lender.ts` (PAN, bank, AML screening, exposure / CA cert) | `customer_onboarding_applications` (stops at `KYC_IN_PROGRESS` / `KYC_REVIEW_REQUIRED`), `lender_profiles` | phase-24 |
| 12 | Lender KYC approval | `/admin/compliance/cases`, `/admin/compliance/cases/[id]/decision` | RBAC | `lib/compliance/maker-checker.ts` (checker approval → `KYC_VERIFIED` and participant `ACTIVE`) | `compliance_cases`, `compliance_case_actions` | **Gap: nothing creates `compliance_cases`** |
| 13 | Lender eligibility | (inside commitment) | — | `lib/compliance/eligibility/service.ts`, `policy-engine.ts` | `participant_eligibility_*`, `identity_records` (DOB: **no writer**) | phase-24, 24.1 |
| 14 | Manual discovery (Model A) | `GET /marketplace/listings`, `/[id]`, `/eligibility`, `/[id]/borrower-identity` | RBAC (+ `assertLenderInvestmentAuthority` for identity) | `lib/marketplace/service.ts` | `marketplace_listings`, `borrower_identity_access_logs` | phase-21.1 |
| 15 | Manual commitment | `/lender/commitments/preview`, `POST /lender/commitments`, `/lender/commitments/exposure` | RBAC | `lib/lender-commitment/service.ts`, `exposure-service.ts` | `lender_commitments`, `lender_commitment_lifecycle_events`, `lender_consent_records` | phase-22.x |
| 16 | Confirm / withdraw commitment | `/lender/commitments/[id]/confirm`, `/[id]/withdraw` | RBAC + CSRF+ | same | same | phase-22.x |
| 17 | Funding threshold / loan formation | `/operations/loan-formation/evaluations(/[id]/maker-review|checker-decision|revoke)`, `/loan-formation/readiness/[id]` | RBAC / ops roles | `lib/loan-formation/aggregation-service.ts`, `readiness-service.ts` | `loan_formation_readiness_evaluations`, `_audit_events` | phase-23.x |
| 18 | CA net-worth certification | `/operations/ca-certifications/**` | RBAC / ops | `lib/compliance/ca-certification-service.ts` | `ca_certification_verification_cases` | phase-22.1 |
| 19 | Agreements | `/agreements`, `/agreements/[id]/{publish,accept,reject,revise,readiness}` | RBAC | `lib/agreements/agreement-service.ts`, `readiness-service.ts` | `p2p_loan_agreements`, `_versions`, `_lender_participations`, `_acceptances`, `_readiness_evaluations`, `_audit_events` | phase-25.x |
| 20 | Servicing | `/servicing/schedules/**`, `/servicing/loans/**`, `/servicing/payments/simulate`, `/servicing/payments/[id]/reverse`, `/servicing/delinquency/evaluate`, `/servicing/collections`, `/servicing/reconciliation/**`, `/servicing/evidence/**` | RBAC + CSRF+ | `lib/servicing/*` | `p2p_repayment_*`, `p2p_simulated_payment_*`, `p2p_lender_repayment_attributions`, `p2p_servicing_*`, `p2p_reconciliation_*`, `p2p_chronology_*`, `p2p_servicing_evidence_objects` | phase-26 |
| 21 | Grievance / privacy | `/compliance/grievances`, `/privacy/requests`, `/admin/grievances`, `/admin/privacy` | RBAC / ADMIN | `lib/compliance/grievance.ts`, `lib/security/privacy-governance.ts` | `grievance_tickets`, `dpdp_data_subject_requests` | phase-34, phase-24-privacy |
| 22 | Notifications | `/notifications`, `/notifications/webhook` | RBAC / HMAC | `lib/notifications/provider.ts` | `in_app_notifications`, `notification_delivery_logs` | phase-13.2 |

## 2. Model A guard routes (verified static 403)

| Route | Response |
|---|---|
| `GET/POST /api/fmpp/invest` | 403 `FMPP_AUTO_INVEST_PROHIBITED` / `FMPP_DECOMMISSIONED` |
| `GET/POST /api/v1/marketplace/auto-invest` | 403 `AUTOMATED_POOLING_PROHIBITED` |
| `GET/POST /api/v1/marketplace/pools` | 403 `AUTOMATED_POOLING_PROHIBITED` |
| `POST /api/v1/lender/investments/commit` | 403 (deprecated in favour of `/lender/commitments`) |

## 3. Legacy prototype routes (SQLite `lendenclub_p2p.db`)

| Route | Entry guard | Behaviour | Concern |
|---|---|---|---|
| `POST /api/escrow/deposit` | **None** | Credits the SQLite wallet; writes a `COMPLETED` "UPI" transaction with a random reference | Customer wallet (AGENTS rule 3); payment marked complete without confirmation (rule 17); float money (rule 11) |
| `POST /api/escrow/withdraw` | **None** | Debits the wallet; writes a `COMPLETED` "IMPS" row | Same |
| `POST /api/marketplace/fund` | **None** | `fundLoanDirectly` from the wallet | Direct funding outside the Model A commitment controls |
| `POST /api/borrower/apply` | **None** | Creates a SQLite loan "listed on marketplace" | Bypasses underwriting / maker-checker (prototype data only) |
| `POST /api/kyc/verify` | **None** | Marks KYC "verified" in SQLite | Fake verification |
| `POST /api/simulate/monthly-cycle` | **None** | Simulates EMI payouts | — |
| `POST /api/pin` | None (rate-limited) | PIN lock / unlock; seeded PIN `1234` | — |
| `GET /api/state` | Returns 401 without a session (own check) | Reads SQLite user / wallet / FMPP | — |
| `POST /api/role/switch` | Blocked with 403 unless the dev persona switch is enabled | — | — |

Callers: `src/context/P2PContext.tsx`, used by `app/layout.tsx`, `app/page.tsx`, `Navbar`, `Header`, `LockScreen`, `KycModal`, `StatementModal`, `LenderDashboard`, `MarketplaceView`, `FmppView`, `BorrowerDashboard`, `CustomerOnboardingFlow`.

Impact boundary: these routes only touch the local SQLite file, not the PostgreSQL ledger. They are still served by any deployed instance and they contradict the platform's stated controls.

## 4. Two onboarding state models (reconciliation needed)

| Table | Written by | Read by |
|---|---|---|
| `onboarding_progress.state` (migration 019) | `VerificationService` (→ `KYC_VERIFIED` / `BANK_VERIFIED` once PAN and bank are verified) | `loan-request/service.ts`, `marketplace/service.ts` |
| `customer_onboarding_applications.status` (migration 007) | `onboarding/borrower.ts` (auto `KYC_VERIFIED`), `onboarding/lender.ts` (→ `KYC_IN_PROGRESS` / `KYC_REVIEW_REQUIRED`), `maker-checker.ts` (→ `KYC_VERIFIED`) | `compliance/eligibility/service.ts` (commitment gate) |

Result: a lender can show `BANK_VERIFIED` in `onboarding_progress` while the commitment gate still sees `KYC_REVIEW_REQUIRED`.
