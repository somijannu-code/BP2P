# Security and Regulatory Gap Register

**As of:** 2026-12-05.

- **Severity:** Critical / High / Medium / Low, judged for a regulated lending platform.
- **Verified:** the finding was confirmed in this pass from source code, config or execution.
- **Reported:** the finding comes from phase reports only.

## A. Verified security and integrity issues

| ID | Severity | Finding | Evidence | Recommended resolution |
|---|---|---|---|---|
| SEC-01 | **High** | Legacy SQLite routes accept unauthenticated mutations: `/api/escrow/deposit`, `/api/escrow/withdraw`, `/api/marketplace/fund`, `/api/borrower/apply`, `/api/kyc/verify`, `/api/simulate/monthly-cycle`, `/api/pin`. Middleware CSRF only applies when a session cookie is present, so cookie-less requests pass straight through. | Route source shows no auth calls; `middleware.ts` CSRF block is conditional on `hasSessionCookie`. | Decommission the legacy layer (routes, `lib/db.ts`, `P2PContext` call sites), or hard-disable it with a 410/403 outside `NODE_ENV=development`. |
| SEC-02 | **High (regulatory design)** | The legacy layer models a customer-held "escrow wallet" (seeded ₹1,45,000, `REAL` balances), marks deposits and withdrawals `COMPLETED` immediately, and allows direct funding outside the Model A commitment controls. | `src/lib/db.ts` schema; deposit/withdraw/fund routes. | Same as SEC-01. Contradicts `AGENTS.md` rules 3, 11 and 17. |
| SEC-03 | Medium | Seeded prototype identity: default PIN `1234`, pre-verified PAN/Aadhaar/bank flags, hard-coded sample bank/IFSC values, a named nominee. All synthetic, but they show up as "verified" in the UI. | `lib/db.ts` defaults. | Remove with the legacy layer. |
| SEC-04 | Medium | Two unsynchronised onboarding state models. The commitment eligibility gate reads `customer_onboarding_applications`, while verification updates `onboarding_progress`. | See API map §4. | Make one table authoritative, or sync them in one transaction. |
| SEC-05 | Medium | Borrower onboarding promotes itself to `KYC_VERIFIED` with no human checker (`onboarding/borrower.ts:204–215`), while lenders need maker-checker. | Source. | Confirm against the Board KYC/AML policy whether borrower KYC needs a checker in some risk categories. |
| SEC-06 | Low | Admin KYC queue: `maker_user_id` falls back to `vc.reviewer_user_id`, which may be the checker. The display can misattribute a maker. | `api/v1/admin/kyc/route.ts:45`. | Return `NULL` when no `MAKER_RECOMMENDED` event exists. |
| SEC-07 | Low | CSP allows `'unsafe-inline' 'unsafe-eval'` for scripts. | `middleware.ts`. | Move to nonce-based CSP before production. |
| SEC-08 | Low | The CI audit gate is `npm audit --audit-level=high \|\| true`, so it never fails. | `ci.yml`. | Make it fail on high/critical in production dependencies (`--omit=dev`). |
| SEC-09 | Low (supply chain) | `npm test` runs `npx tsx` without `tsx` in devDependencies, so the test toolchain is downloaded unpinned at run time. | `package.json`. | Add a pinned `tsx` devDependency. |
| DEP-01 | Medium (dev-only) | 9 dev-dependency vulnerabilities (4 high, 5 moderate): `eslint`, `eslint-config-next` 14.2.15, `@next/eslint-plugin-next`, `glob`, `minimatch`, `tar`, `rimraf`, `flat-cache`, `file-entry-cache`. Production audit shows 0. | `npm audit` executed 2026-12-05. | Upgrade `eslint-config-next` to match Next 16 and move to ESLint 9/10 flat config. This is a major upgrade, so plan it as its own change. |
| CI-01 | **High (process)** | No CI has ever run. The workflow file is invalid YAML. | PyYAML: `mapping values are not allowed here`, line 30, col 21. | Quote the six `Gate N: …` step names. |

## B. Fail-closed controls confirmed in code

| Control | Location | State |
|---|---|---|
| `FINANCIAL_ENVIRONMENT=sandbox` | `.env.local` (key and value checked, no secrets shown) | sandbox |
| 11 `LIVE_*_ENABLED` flags | ESCROW, DISBURSEMENT, COLLECTIONS, ESIGN, FINERACT_POSTING, AADHAAR_KYC, PAN_VERIFICATION, BUREAU_PULL, SANCTIONS_SCREENING, CKYCR, REGULATORY_REPORTING | all `false` |
| `APP_ENV` | `.env.local` | `staging` |
| Provisional policy blocked in production | `eligibility/policy-engine.ts:112–114` | active |
| Simulated KYC blocked in production | eligibility service | active (56.6 evidence) |
| Model A stubs | 4 routes | static 403 |
| Evidence registry | `regulatory-evidence-registry.ts` | defaults to `PENDING_INSPECTION`; VERIFIED needs reviewer, SHA-256 and timestamp |
| CRM isolation | `infrastructure/oci-prod/main.tf` header | declared |

## C. Regulatory evidence (21 categories), all `PENDING_INSPECTION`

The repository contains **no** evidence documents for any category. The only binary documents present are logos. Nothing can be inspected or approved.

| # | Category | Status | Owner action required |
|---|---|---|---|
| 1 | RBI_COR (NBFC-P2P Certificate of Registration) | PENDING_INSPECTION | Provide CoR, or evidence of application status |
| 2 | CA_NOF_2CR_CERTIFICATE (Net Owned Fund ≥ ₹2 crore) | PENDING_INSPECTION | Statutory auditor / CA certificate |
| 3 | TRUSTEE_AGREEMENT (escrow trustee) | PENDING_INSPECTION | Executed trustee and escrow bank agreements |
| 4 | BOARD_COMMENCEMENT_APPROVAL | PENDING_INSPECTION | Board resolution |
| 5 | BOARD_MATCHING_POLICY | PENDING_INSPECTION | Board-approved Model A matching policy |
| 6 | BOARD_KYC_AML_POLICY | PENDING_INSPECTION | Board-approved KYC/AML policy |
| 7 | CIC_MEMBERSHIP | PENDING_INSPECTION | Membership with all four CICs |
| 8 | CIC_REPORTING_ARRANGEMENT | PENDING_INSPECTION | Reporting format and calendar agreement |
| 9 | PRINCIPAL_GRIEVANCE_OFFICER | PENDING_INSPECTION | Appointment letter and published contact details |
| 10 | DPDP_COMPLIANCE_RECORD | PENDING_INSPECTION | DPDP compliance assessment |
| 11 | BUSINESS_CONTINUITY_PLAN | PENDING_INSPECTION | Approved BCP |
| 12 | DISASTER_RECOVERY_POLICY | PENDING_INSPECTION | Approved DR policy (technical DR tests are reported separately) |
| 13 | INDEPENDENT_IT_SYSTEM_AUDIT | PENDING_INSPECTION | IS audit report |
| 14 | CYBERSECURITY_FRAMEWORK_ASSESSMENT | PENDING_INSPECTION | Assessment report |
| 15 | VENDOR_AGREEMENTS | PENDING_INSPECTION | Executed vendor contracts |
| 16 | OUTSOURCING_CONTROLS | PENDING_INSPECTION | Outsourcing policy and register |
| 17 | ENACH_DOCUMENTATION | PENDING_INSPECTION | NPCI / sponsor bank onboarding |
| 18 | ESIGN_DOCUMENTATION | PENDING_INSPECTION | eSign ASP agreement |
| 19 | PAYMENT_PROVIDER_AGREEMENTS | PENDING_INSPECTION | Payment aggregator / bank agreements |
| 20 | CREDIT_BUREAU_AGREEMENTS | PENDING_INSPECTION | Bureau data agreements |
| 21 | FINERACT_ACCOUNTING_SIGNOFF | PENDING_INSPECTION | Finance / auditor sign-off on chart of accounts and GL mapping |

Additional prerequisites outside the registry:

- `BANKSCART_POLICY_2025_V1` needs Board approval and a production-authorisation record.
- Real KYC, PAN, CKYC and AML provider contracts are needed.
- Legal review of the agreement templates is needed.

## D. Open items that are reported only (not re-verified in this pass)

- Neon backup and restore parity and pool safety (56.6).
- Upstash TLS connectivity (56.5).
- PG16 local DR test (56.4).
- Terraform validate (56.4).
- Live HTTP UAT results (56.6 / 56.7).
- The OCI staging host's state, after the long SSH / serial-console recovery history in phases 47–54.
