# API and Database Map

Updated 22 Dec 2026. 218 route files / 316 methods under `src/app/api/v1`; 163 tables across 66 migrations. The authoritative per-route authorisation list (auth, roles, CSRF, ownership, rate limit) is generated in `docs/security/ROUTE_AUTH_MATRIX.md` — regenerate with `npx tsx scripts/security/route-auth-matrix.ts`. Routes with no in-app caller are classified in `docs/architecture/UNUSED_ROUTES.md`.

Conventions: every mutating method passes CSRF in middleware (8 documented exemptions); staff checks use `AdminRbacService.authorize(permission)` or `RBACGuard.requireExactRole`; customer `[id]` routes check ownership; 5xx responses go through `redactInternal`.

| Stage | Main routes | Service | Main tables | Who | Tests |
|---|---|---|---|---|---|
| Auth | `auth/login`, `auth/logout`, `auth/csrf`, `auth/recovery`, `onboarding/register`, `onboarding/verify-email` | `lib/auth/*` | auth_users, auth_sessions, auth_*_tokens | public (throttled) | 12.x, 17, 62, 63, 77 |
| Onboarding / KYC | `onboarding/borrower|lender`, `onboarding/digilocker/*`, `onboarding/selfie`, `admin/kyc` | `lib/onboarding/*`, `lib/kyc/*` | customer_onboarding_applications, identity_records, verification_cases, compliance_cases | customer; KYC staff | 18, 58, 65, 72 |
| KYC files | `borrower/documents`, `lender/documents`, `documents/kyc/[id]/*` | `lib/documents/*` | kyc_documents, kyc_document_blobs, kyc_document_access_log | owner; ADMIN, COMPLIANCE, KYC_OFFICER, UNDERWRITER | 79 |
| Loan request | `loan-requests`, `loan-requests/[id]`, `/[id]/submit` | `lib/loan-request/*` | borrower_loan_requests, loan_request_lifecycle_events | BORROWER (own) | 20, 65R, 74, 78 |
| Underwriting | `underwriting/applications`, `admin/underwriting` | `lib/underwriting/*` | underwriting_applications, underwriting_review_events | UNDERWRITER maker/checker | 19, 70 |
| Listing | `marketplace/listings` (POST maker), `admin/marketplace/listings/[id]/review`, `operations/listing-extensions` | `lib/marketplace/*` | marketplace_listings, listing_state_history, p2p_listing_deadline_extensions | OPS maker/checker; GET lists currently public (OPEN) | 21, 74, 75 |
| Commitment | `lender/commitments`, `/preview`, `/[id]/confirm`, `/[id]/withdraw`, `/exposure` | `lib/lender-commitment/*` | lender_commitments, lender_commitment_lifecycle_events | LENDER (own) | 22, 59, 77, 78 |
| Formation | `operations/loan-formation/evaluations`, `/[id]/maker-review`, `/[id]/checker-decision` | `lib/loan-formation/*` | p2p_loan_agreement_readiness_evaluations | OPS maker/checker | 23, 59 |
| Agreement + KFS | `agreements`, `/[id]/publish`, `/[id]/accept`, `/[id]/kfs`, `/[id]?format=pdf` | `lib/agreements/*`, `lib/borrower/kfs.ts` | p2p_loan_agreements, _versions, _acceptances, p2p_kfs_acknowledgements | parties; staff | 25, 60, 73, 79 |
| Funding | `operations/funding-calls`, `lender/payins/[id]/pay` | `lib/funding/*` | p2p_funding_calls, p2p_lender_payins | OPS; LENDER (own) | 65D |
| Disbursement | `operations/disbursements`, `/[id]/approve`, `/[id]/execute` | `lib/disbursement/*` | p2p_disbursements, p2p_disbursement_lender_debits, journal_* | OPS maker/checker, FINANCE | 65C–65F |
| Repayment | `borrower/repayments/pay`, `operations/collections/[id]/distribute` | `lib/collections/*` | p2p_borrower_collections, p2p_collection_payouts, p2p_repayment_installments | BORROWER (own); OPS | 65J–65M |
| Servicing | `servicing/loans/[id]`, `/repayments`, delinquency routes | `lib/servicing/*` | p2p_repayment_schedules, delinquency_*, p2p_servicing_* | owner borrower; servicing staff | 26, 61 |
| Cooling-off | `borrower/loans/[id]/cooling-off`, `operations/cooling-off-exits` | `lib/borrower/cooling-off.ts` | p2p_cooling_off_exits, p2p_cooling_off_lender_payouts | BORROWER; OPS maker/checker | 73 |
| Write-off | `operations/write-offs` | `lib/servicing/write-off-service.ts` | p2p_loan_write_offs, p2p_write_off_lender_losses, p2p_write_off_recoveries | OPS maker/checker | 74, 75 |
| Closure | `operations/loan-closures`, `/[agreementId]/decision`, `borrower/repayments/noc` | `lib/servicing/p2p-closure.ts` | p2p_loan_closures | OPS maker / checker; BORROWER | 70 |
| Borrower views | `borrower/dashboard`, `borrower/loans`, `/[id]`, `/[id]/statement` | `lib/collections/views.ts`, `lib/borrower/statement.ts` | as above | BORROWER (own) | 70, 73, 78 |
| Lender views | `lender/dashboard`, `lender/portfolio`, `lender/orders`, `lender/statements`, `lender/interest-certificate` | `lib/lender/portfolio-service.ts` | as above | LENDER (own) | 73, 78 |
| Notifications | `notifications`, `me/notification-preferences`, `me/language` | `lib/notifications/*`, `lib/i18n/*` | in_app_notifications, notification_preferences | customer | 65N, 73, 75 |
| Public | `public/portfolio-performance` | `lib/reporting/portfolio-performance.ts` | p2p_portfolio_snapshots | public | 73, 74 |
| Staff reports | `admin/analytics` | `lib/reporting/staff-analytics.ts` | — | VIEW_REPORTS_ANALYTICS | 12.1, 79 |
| Jobs | `internal/cron/run` (x-cron-secret), `admin/jobs/run` | `lib/jobs/job-runner.ts` | scheduled_job_runs | scheduler; ADMIN/OPS | 72, 73, 74 |
| Webhooks | `webhooks/deepvue/workflow-run` | `lib/kyc/*` | identity_workflow_runs | unsigned, throttled, body not trusted (OPEN) | 68, 77 |
| Refusal stubs (Model A) | `fmpp/invest`, `marketplace/pools`, `lender/investments/commit|preview` | — | — | always refuse | 17.1, 21.1 |

Ledger: `journal_entries` / `journal_lines` (balanced, immutable, DB-enforced), `ledger_accounts`, `escrow_*` (accounts, transfer requests, statement imports, reconciliation). Idempotency: `idempotency_keys` and per-entity unique keys (e.g. notification event_key, cooling-off payout keys).
