# Phase 59: Model A Lender Commitment, End to End (sandbox)

**Date:** 2026-12-05 (IST)  **Branch:** `phase-57/integrity-closure`  **Skills applied:** senior-backend, code-reviewer, vulnerability-scanner

## Harness
`scripts/uat/phase59-commitment-flow.ts` runs **in-process** through the real API route handlers, using server-side sessions created exactly as login creates them (`auth_sessions` row + signed token, MFA verified). The same flow is used:
- by the regression suite (`tests/phase-59/commitment-uat.test.ts`, embedded database), in two modes: straight-through KYC and officer review;
- by the owner-run Neon sandbox script (`npx tsx scripts/ops/sandbox-uat-phase59.ts`). It refuses unless the environment is sandbox, all 11 LIVE flags are false, the database is `neondb`, and migration 040 is applied.

Borrower and ACTIVE listing are seeded as in the Phase 23 tests (borrower → listing was proven live in Phase 56.6). The lender goes entirely through the APIs. Cleanup **disables** everything created (participants `DEACTIVATED`, logins `DISABLED`, sessions revoked, listing `WITHDRAWN`, open commitments `WITHDRAWN`). Nothing is deleted, because the audit logs are immutable by design.

## Result (embedded database, both modes, 2026-12-05 ~11:05 UTC)

| Step | Straight-through | Officer review |
|---|---|---|
| Onboarding refused without consent | 400 `CONSENT_REQUIRED` | 400 |
| Lender onboarding API | 200, `KYC_VERIFIED` (identity `AUTO_VERIFIED`) | 200, `KYC_REVIEW_REQUIRED` (`PEP_REVIEW_REQUIRED`) |
| Maker assign / recommend | — | 200 / 200 |
| Maker approving own case | — | **403** |
| Checker with spoofed `checkerUserId` | — | **403** |
| Independent checker approves | — | 200 → `KYC_VERIFIED` |
| Bank verification API | 200 `VERIFIED` | 200 `VERIFIED` |
| Lender eligibility | **eligible, 0 blockers** | **eligible, 0 blockers** |
| Auto-invest (Model A guard) | 403 | 403 |
| Commitment preview | 200 | 200 |
| Draft | 201 `PENDING_CONFIRMATION` | 201 |
| Idempotent replay (same key) | same commitment, 1 row | same |
| Confirm without affirmative consents | 400 | 400 |
| Confirm with consents | 200 `COMMITTED` | 200 |
| Withdraw before funding closes | 200 `WITHDRAWN` | 200 |
| Second commitment confirmed | 201 / 200 | 201 / 200 |
| Lender portfolio API | 200 | 200 |
| Loan formation on a 50%-funded listing | `FORMATION_BLOCKED` (funding target not met) | same |
| Cleanup | 2 participants deactivated, 4 logins disabled | + 3 sessions revoked |

Before the fix below, review mode also proved the fail-closed gate: a lender still under review was **refused** a commitment ("KYC status is KYC_REVIEW_REQUIRED").

**This closes the Phase 56.6 / 56.7 "manual commitment and withdrawal NOT_TESTED" finding at integration level.** The Neon sandbox run is the remaining live confirmation (owner-run).

## Security fixes found during the phase (vulnerability-scanner)

1. **High, confirmed:** `POST /api/v1/admin/compliance/cases/[id]/decision` used `Number(body.checkerUserId) || auth.userId || 202`. A maker could approve their own KYC / PEP / sanctions case by sending another user id, bypassing maker-checker segregation of duties. Now fixed:
   - the checker is derived only from the session; a mismatching `checkerUserId` → 403;
   - only checker or compliance roles may decide (403 otherwise);
   - signed-out requests → 401;
   - the decision value is validated;
   - a rejection requires a written reason.
2. **Medium:** the same route verified the session signature only, so a revoked checker session could still decide. It now uses `extractAuthVerified` (Redis / PostgreSQL revocation check), consistent with the case-assignment route.
3. Scan of all API routes for body-supplied maker / checker / actor ids: no other occurrence.

## Checks

| Check | Result |
|---|---|
| Full regression (no `DATABASE_URL`) | **2,544 passed / 0 failed** |
| `tsc --noEmit` | PASS |
| `npm run lint` | 0 errors, 12 warnings |
| Neon UAT script refusal gates (production env, LIVE flag on) | refused, nothing created |
| Neon sandbox UAT | **NOT_TESTED**: owner-run pending |

## Notes
- The loan-formation blockers also show the seeded borrower lacks KYC evidence (seed is minimal by design). Full loan formation → agreement is Phase 60.
- On Neon, if the AML watch-list sources are stale, lender onboarding goes to officer review automatically; the harness then drives the maker → checker path.
