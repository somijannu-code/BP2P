# Phases 65P–65S — Second Parallel Wave

**Date:** 2026-12-07 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Built in parallel by four workstreams, each in a private copy of the repository based on `e8d166d`, delivered as patches and integrated centrally. A fifth workstream (DigiLocker and selfie onboarding screens) was stopped by the owner and is **not** included.

## 1. Delivered
| Phase | Delivered |
|---|---|
| 65P | **RBI borrower-identity disclosure on the real Model A flow** (closes F65-23). The old route read the legacy `loans` table, which real listings never fill, so it always returned "not found"; it also identified the lender by login id instead of lender participant. The new service applies the existing rule: only a lender with a COMMITTED or CLOSED commitment on the listing (or a participation in its agreement), and only while the borrower's latest `BORROWER_IDENTITY_DISCLOSURE` consent is GRANTED. It returns the verified name, masked PAN, city and state, amount, rate, tenure and the platform assessment. Every attempt is logged (granted or refused) and responses are never cached. Signed-out callers get 401. Shown in the lender commitment "Details" view. Migration **052** records the listing on each log entry. The legacy invest path is **kept**: its `loan_allocations` table is still read by exposure caps, servicing, settlement, e-sign and privacy code (evidence in the workstream notes) |
| 65Q | **Staff display names** (closes F65-25). Migration **051** adds `auth_users.display_name`, for staff only: 2–80 characters, no `@`, `<`, `>` or control characters. An admin sets it through the staff API (`SET_DISPLAY_NAME`, audit-logged with old and new value) or the `/admin/staff` page. Names appear on the Disbursement Desk, reconciliation items and the readiness queue; with no name set, a role label is shown, and no emails appear. The sandbox seeder gives staff accounts names |
| 65R | **Borrower loan-request declarations** (closes F65-24). The active apply screen **could not submit at all**: it sent no consent and no CSRF header. A shared declaration list (five declarations, versioned) is used by both the screen and the server. The borrower states their borrowing on other P2P platforms, and every declaration must be ticked. The server refuses any missing declaration by name and stores its own text and version, never client-supplied text. 13 existing submissions in the Phase 19/20 suites now supply the declarations; no check was weakened |
| 65S | **Digio adapter** (unverified, off by default). Implemented only where confirmed from public sources: Basic authentication, sandbox and production hosts, KYC create-request and get-result, and eSign upload (sandbox host only). Everything unconfirmed throws `PROVIDER_MAPPING_UNCONFIRMED`: DigiLocker journey URL, face match, liveness, penny drop, PAN, CKYC and eNACH. Selectable through the pilot guard (`KYC_PROVIDER=digio`) under the same internal-tester conditions. Secrets are redacted. Owner-run `scripts/ops/digio-smoke.ts`. Sources: `docs/implementation/phase-65/DIGIO_ADAPTER_NOTES.md` |

Also on this branch: test 57.3 was updated for the role-free public shell (`c23e4fa`).

## 2. Evidence
| Check | Result |
|---|---|
| New suites: 65P 36, 65Q 44, 65R 11, 65S 18 | PASS |
| Full regression (125 suites, including the sandbox test-account suite from `0081112`/`e8d166d`) | **3,334 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (65 warnings) / 88 of 88 |
| Neon sandbox | **NOT_TESTED** — apply 041–052 |

## 3. Live Deepvue checks through the owner's Deepvue connector (owner-approved, owner's own identity)
| Check | Outcome | Meaning |
|---|---|---|
| DigiLocker consent | `granted`, but every document field empty, and no photo or PDF | No document was shared; the Aadhaar document was probably not selected on the consent screen. The connector's normalised fields are: `digilocker_id`, `name`, `dob`, `gender`, `mobile`, `aadhaar_masked`, `address`, plus photo and PDF |
| PAN verification | `SOURCE_FAILURE` ("Unable to validate") | An upstream registry failure, not an invalid PAN. Not retried (billed) |
The connector returns **normalised** payloads, not Deepvue's raw REST fields, so the adapter's unconfirmed mappings (PAN, DigiLocker redirect parameter) **remain unconfirmed**. The app has no Deepvue credentials in `.env.local`, and the agent workspace cannot reach `*.deepvue.tech`.

## 4. Findings
| # | Finding | Severity |
|---|---|---|
| F65-27 | No screen asks borrowers for `BORROWER_IDENTITY_DISCLOSURE` consent, so lenders will see "borrower has not consented" until one does | **High** |
| F65-28 | **Fabricated credit score:** listing creation falls back to a score of 750 when there is no underwriting assessment, and listing screens repeat that fallback | **High** |
| F65-29 | The loan-application wizard collects income, expenses and debts but does not save them to the financial profile, so a borrower without a profile is still blocked at submission | Medium |
| F65-30 | DigiLocker and selfie onboarding screens (65B) not delivered (workstream stopped). The partial, unreviewed work stays outside the repository | — |
| F65-31 | Compliance to confirm the paragraph references in the borrower declarations (Para 27/30) | Low |
| F65-32 | `/admin/borrowers/[id]` and `/admin/lenders/[id]` still show staff as "User #…" | Low |
