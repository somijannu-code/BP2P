# API routes with no screen or script caller (Phase 79, 21 Dec 2026)

Found by scanning every `src/app/api/**/route.ts` URL against all non-API source (`src/`, `scripts/`). 36 routes had no caller. Auth checks were kept on every route that stays. The authorisation matrix (`docs/security/ROUTE_AUTH_MATRIX.md`) is regenerated after changes.

| Decision | Count |
|---|---|
| Keep — called from outside the app | 3 |
| Keep — deliberate refusal stubs | 4 |
| Keep — tested staff/customer API, no screen yet (screen candidate) | 25 |
| Retired — now 410 Gone with a pointer to the replacement | 4 |

## Retired (410 Gone)
| Route | Why | Use instead |
|---|---|---|
| `GET/POST /api/v1/onboarding/applications` | Security gap: took the login id as the participant id (falling back to participant 1) and saved drafts for any application id in the body. No caller. | `/api/v1/onboarding/progress`, `/api/v1/onboarding/borrower`, `/api/v1/onboarding/lender` |
| `POST /api/v1/onboarding/kyc/verify` | Security gap: any signed-in user could check an arbitrary PAN or bank account; filled in a made-up name. No caller. | Onboarding verification routes (`/api/v1/onboarding/verification/*`) |
| `POST /api/v1/underwriting/evaluate/[id]` | Re-ran the scoring engine outside maker-checker review and could change a decision without review. Scoring already runs on submit. No caller or test. | `/api/v1/admin/underwriting` |
| `GET /api/v1/loan-formation/readiness/[id]` | Superseded by the route the loan-formation screen uses. No caller or test. | `/api/v1/operations/loan-formation/evaluations/[id]` |

## Keep — called from outside the app
| Route | Caller |
|---|---|
| `POST /api/v1/internal/cron/run` | External scheduler with `CRON_SECRET` (docs/operations/SCHEDULED_JOBS.md) |
| `POST /api/v1/webhooks/deepvue/workflow-run` | Deepvue callback (unsigned; body not trusted, run re-read from Deepvue, throttled) |
| `GET /api/v1/public/portfolio-performance` | Public JSON for the RBI portfolio disclosure; the page renders server-side |

## Keep — deliberate refusal stubs
| Route | Why kept |
|---|---|
| `/api/fmpp/invest` | Explicit Model A refusal: no FMPP / auto-invest |
| `/api/v1/marketplace/pools` | Explicit Model A refusal: no pooled lending |
| `POST /api/v1/lender/investments/commit`, `/preview` | Legacy Phase 21 refusals (403); asserted by Phase 17.1 / 21.1 tests. Lenders commit through `/api/v1/lender/commitments` |

## Keep — API without a screen (candidates for staff screens)
| Route | Notes |
|---|---|
| `/api/v1/servicing/reconciliation` (+ `run`, `cases`, `cases/[id]/review`, `cases/[id]/verify-evidence`, `chronology-resolve`) | **Screen added (Phase 82): `/admin/servicing-reconciliation`.** Run, daily five-way batches, case lookup by case or instalment, checker review, evidence verification, chronology resolve. Case creation (`POST cases`, needs evidence hashes) is still API-only. |
| `/api/v1/servicing/evidence`, `/evidence/[uuid]` | **List screen added (Phase 82)** on `/admin/servicing-cases` (per loan, for VIEW_SERVICING_OVERSIGHT / VIEW_DOCUMENT_VAULT). Upload, new version and delete stay API-only. |
| `/api/v1/servicing/notes`, `/servicing/collections`, `/servicing/operations/dashboard` | **Screen added (Phase 82): `/admin/servicing-cases`** uses the ops dashboard and adds notes. Gap: no GET for saved notes (the read exists in `DelinquencyService` but has no route). `/servicing/collections` serves the legacy `collection_cases` tables, a second case system; still no screen — owner decision whether to retire it. |
| `/api/v1/admin/tasks`, `/admin/tasks/[id]` | **Screen added (Phase 82): `/admin/tasks`** (application review tasks; decisions with typed note). |
| `/api/v1/admin/integrations`, `/admin/compliance/metrics` | **Read-only screen added (Phase 82): `/admin/integrations`.** Its POST actions duplicate `/admin/reconciliation` and `/admin/ledger` and have no button. `/admin/compliance/metrics` still has no screen (the compliance centre covers most of it). Note: the integrations GET does not map a role refusal through `authErrorResponse`, so a refused role may get 500 instead of 403 (page gate hides it; fix in the route). |
| `/api/v1/auth/admin/assign-role` | Role assignment; security-tested (Phases 13, 21). Duplicate of `PATCH /api/v1/admin/staff` (ASSIGN_ROLE), which `/admin/staff` already uses. No screen on purpose; retire after merging those tests. |
| `/api/v1/auth/revoke`, `/api/v1/auth/oidc/logout` | **`/auth/revoke` now used by `/admin/staff` (Phase 82)**: "Sign out everywhere", ADMIN only, typed reason stored on each revoked session, confirm dialog; recent access events shown on the same page. `oidc/logout` stays API-only (SSO). |
| `/api/v1/underwriting/assess`, `/underwriting/review` | Phase 19 underwriting-application assessment and its own maker-checker, tested in Phase 19.2. Overlaps the review that screens use (`/api/v1/admin/underwriting`). No screen on purpose (Phase 82) to avoid a second review path. Open: confirm whether the Phase 19 path still drives any decision; if not, retire. |
| `/api/v1/onboarding/verification/review` | Staff KYC exception review (tested). The KYC screen uses `/api/v1/admin/kyc`; check overlap before retiring. |
| `/api/v1/loan-requests/eligibility`, `/marketplace/listings/eligibility` | Self-check APIs for borrower and lender eligibility; usable by future UI. |
| `/api/v1/lender/commitments/exposure` | Lender exposure read; the home and limits screens use the dashboard API with the same exposure rule. |
| `POST /api/v1/borrower/repayments/payoff/pay` | Early payoff; blocked until the Board approves the prepayment policy (`PREPAYMENT_POLICY_NOT_APPROVED`). |
