# Implementation Status Matrix

Updated 22 Dec 2026 (HEAD `3f3e2a1`). Statuses: IMPLEMENTED_AND_VERIFIED (automated tests pass **and** exercised on the Neon sandbox), IMPLEMENTED_UNVERIFIED (tests pass, not yet exercised on Neon or with real providers), PARTIALLY_IMPLEMENTED, BLOCKED, NOT_TESTED, NOT_IMPLEMENTED. Test suites are named by phase in `tests/run-all-tests.ts`; latest full run 4,158 / 0 failed.

| Feature | Source files | Database evidence | Tests | Status | Evidence | Remaining work |
|---|---|---|---|---|---|---|
| Registration, sessions, staff TOTP MFA | `lib/auth/*`, `api/v1/auth/*` | auth_users, auth_sessions | 12.x, 17, 62, 63 | IMPLEMENTED_AND_VERIFIED | Live sign-in sweep of all roles (21 Dec) | — |
| Email verification and password recovery | `lib/notifications/auth-emails.ts` | auth_email_verification_tokens, auth_recovery_tokens | 71 | IMPLEMENTED_UNVERIFIED | Provider NOT_CONFIGURED in sandbox | Owner: email provider |
| Onboarding + Deepvue PAN Basic, penny drop | `lib/onboarding/*`, `lib/kyc/providers/deepvue-*` | identity_records, bank_verification_requests | 65Y–65Z, 68 | BLOCKED | Live calls refused `IP_NOT_ALLOWLISTED` | Owner: fixed IP + allow-list |
| DigiLocker Aadhaar, selfie/face match | `lib/kyc/identity/digilocker-selfie-service.ts` | identity_digilocker_sessions, identity_selfie_checks | 72 | IMPLEMENTED_UNVERIFIED | Redirect parameter unconfirmed live | https APP_BASE_URL, Deepvue allow-list |
| KYC decision, maker-checker cases | `lib/kyc/identity-verification-service.ts`, `lib/compliance/maker-checker.ts` | identity_verification_decisions, compliance_cases | 58, 66 | IMPLEMENTED_AND_VERIFIED | Sandbox accounts verified | PAN Plus unavailable → manual review |
| KYC document storage + scan | `lib/documents/*`, `api/v1/documents/kyc/*` | kyc_document_blobs, kyc_document_access_log (066) | 79 documents | IMPLEMENTED_UNVERIFIED | 066 not applied; vault keys not set; ClamAV not configured (SKIPPED) | Owner: apply 066, set keys, optional ClamAV |
| Loan request, declarations, EMI day | `lib/loan-request/*` | borrower_loan_requests | 20, 65R, 74 | IMPLEMENTED_AND_VERIFIED | Sandbox loans 1–2; EMI day needs 062 (applied) | — |
| Underwriting maker-checker | `lib/underwriting/*` | underwriting_* | 19, 65U, 70 | IMPLEMENTED_AND_VERIFIED | Live run 18 Dec | Board: pricing / eligibility policy |
| Listing, publish, funding window, expiry, extension | `lib/marketplace/*`, `jobs/listing-expiry-job.ts` | marketplace_listings, p2p_listing_deadline_extensions | 21, 74, 75 | IMPLEMENTED_UNVERIFIED | Expiry/extension not observed on Neon | Scheduler (CRON_SECRET) |
| Model A commitment, withdraw, caps | `lib/lender-commitment/*` | lender_commitments | 22, 59, 78 | IMPLEMENTED_AND_VERIFIED | Commit/withdraw live 18 Dec; caps rule changed 21 Dec | Compliance: confirm cap reading |
| Loan formation maker-checker | `lib/loan-formation/*` | p2p_loan_agreement_readiness_evaluations | 23, 59, 71 | IMPLEMENTED_AND_VERIFIED | Live 18 Dec | — |
| Agreement + KFS acknowledgement | `lib/agreements/*`, `lib/borrower/kfs.ts` | p2p_loan_agreements, p2p_kfs_acknowledgements | 25, 60, 73 | IMPLEMENTED_AND_VERIFIED | KFS endpoint verified live 20 Dec | eSign live adapter (external) |
| Funding call, pay-in, T+1 refund | `lib/funding/*` | p2p_funding_calls, p2p_lender_payins | 65D | IMPLEMENTED_AND_VERIFIED | Live 18 Dec (sandbox rail) | Escrow bank (regulatory) |
| Disbursement maker-checker | `lib/disbursement/*` | p2p_disbursements | 65C–65F | IMPLEMENTED_AND_VERIFIED | Live 18 Dec (sandbox) | Live rail (regulatory) |
| Repayment, payouts to lenders | `lib/collections/*` | p2p_borrower_collections, p2p_collection_payouts | 65J–65K | IMPLEMENTED_AND_VERIFIED | EMI #1 paid and distributed | eNACH/UPI (regulatory) |
| Delinquency, NPA, reminders, notifications | `lib/servicing/*`, `jobs/*`, `notifications/lifecycle*` | delinquency_*, in_app_notifications | 26, 73 | IMPLEMENTED_UNVERIFIED | Seeded-data tests only | Scheduler; observe on Neon |
| Write-off + recovery | `lib/servicing/write-off-service.ts` | p2p_loan_write_offs, p2p_write_off_* | 74, 75 | IMPLEMENTED_UNVERIFIED | No NPA loan on Neon | — |
| Closure + NOC (PDF) | `lib/servicing/p2p-closure.ts`, `documents/pdf/*` | p2p_loan_closures | 70, 79 | IMPLEMENTED_AND_VERIFIED | Loan 2 closed 18 Dec; statement PDF verified 22 Dec | — |
| Cooling-off exit + settlement | `lib/borrower/cooling-off.ts` | p2p_cooling_off_exits, p2p_cooling_off_lender_payouts | 73 | IMPLEMENTED_UNVERIFIED | Refusals verified live; no exit run on Neon | — |
| Early payoff payment | `api/v1/borrower/repayments/payoff/pay` | loan_settlement_quotes | 65M | BLOCKED | `PREPAYMENT_POLICY_NOT_APPROVED` | Board: prepayment policy |
| Penal charges | `lib/pricing/servicing-policy.ts` | — | 74 | BLOCKED | Disclosed only, not levied | Board approval |
| Lender portfolio, statements, interest certificate | `lib/lender/portfolio-service.ts` | — | 73, 78, 79 | IMPLEMENTED_AND_VERIFIED | Figures matched live 21 Dec | TDS policy (Board) |
| Public portfolio performance, snapshots | `lib/reporting/portfolio-performance.ts` | p2p_portfolio_snapshots | 73, 74 | IMPLEMENTED_UNVERIFIED | Page live; month-end job not yet run | Scheduler |
| Staff portal, menus = API rules, Reports | `src/app/admin/**`, `lib/admin/page-access.ts` | — | 79 staff | IMPLEMENTED_UNVERIFIED | Static + role-table tests; not swept live after change | Live sweep |
| Hindi language | `lib/i18n/*` | participants.preferred_language (065) | 75, 76 | IMPLEMENTED_AND_VERIFIED | Borrower and lender pages checked live 21 Dec | Landing/login English (other session) |
| Help centre | `lib/help/*`, `app/help` | — | 74 | IMPLEMENTED_AND_VERIFIED | Live | — |
| Scheduled jobs endpoint | `api/v1/internal/cron/run`, `lib/jobs/job-runner.ts` | scheduled_job_runs | 72 | IMPLEMENTED_UNVERIFIED | `CRON_SECRET` not set | Owner: scheduler |
| AML / sanctions screening | `lib/compliance/*` | aml_* | 7.x, 72 | PARTIALLY_IMPLEMENTED | Sandbox lists; URL unset | Live list source |
| Credit bureau / CIC reporting | `lib/servicing/types.ts` capabilities | — | — | NOT_IMPLEMENTED | Capabilities marked "Not implemented" | CIC membership (regulatory) |
| CKYC | `lib/kyc/providers/*` | — | 18 | BLOCKED | Live path throws `LIVE_CKYC_NOT_CONFIGURED` | CERSAI access |
| Escrow trustee / live payments / eNACH / eSign | sandbox providers | — | 65x | BLOCKED | All `LIVE_*` false by design | RBI CoR, trustee, bank |
| Monitoring / alerts | `lib/infra/alerts.ts` | — | 72 | IMPLEMENTED_UNVERIFIED | `ALERT_WEBHOOK_URL` unset | Owner |
| Backups | `scripts/ops/*backup*` | — | 56 | PARTIALLY_IMPLEMENTED | Owner-run only, verified per migration | Scheduled backups |
| Route authorisation | `tests/phase-77/*` | — | 77 | IMPLEMENTED_AND_VERIFIED | 316 methods; 26 refusal probes | OPEN items (gap register) |
