# Phases 65W–65X — Final Pass: Server Fixes, Signed-in Screen Review, Lint to Zero

**Date:** 2026-12-08 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Two workstreams were built in private copies based on `88ef976`. One file (`VerificationDashboard.tsx`) was changed by both; it was combined with a three-way merge, with no conflicts.

## 65W — Server fixes (closes F65-33 to F65-37)
| # | Fix |
|---|---|
| F65-33 | Both consent routes (general and verification): CSRF required on cookie-authenticated mutations; only a purpose code plus `affirmative: true` is accepted, and client text is ignored; the server records its own versioned text; unknown purposes are refused; own record only; every grant and withdrawal audited. The two UI callers were updated |
| F65-34 | "Latest consent" lookups break ties by `id DESC` (UUID ids: deterministic, but not strictly chronological on the last key) |
| F65-35 | Withdrawing identity-disclosure consent pauses the borrower's listings that have no committed lenders, in the same transaction; listings with commitments stay up and the borrower is told why. Re-granting does not auto-resume (operations resumes) |
| F65-36 | Listings from the older publish route now show their real underwriting evaluation. Remaining gap: the grade filter matches any evaluation of that grade for the application |
| F65-37 | Saving the financial profile links the borrower's own unlinked DRAFT requests. The other-P2P declaration is kept, and resets only when the figure changes |

## 65X — Signed-in screen review and lint to zero
Removed fabricated or misleading content:
- The "ICICI Trustee Escrow" and "ICICI/Axis Bank" partner claims and the "trustee-governed escrow" claim.
- The lender footer's "Regulated under RBI…" (it now says Bankscart is not yet registered).
- A dead `.internal` grievance email, a "board-approved" 48-hour target claim and an unverified office address.
- "(Phase 18)" labels shown to users.
- A verification form opening pre-filled with a fake PAN, name and account; the clearly labelled synthetic test buttons stay.

Other changes:
- Pop-up alerts in the commitment dialog replaced with in-dialog errors.
- **F65-32:** the admin borrower and lender detail pages show staff display names (or role fallbacks), with no emails.
- **ESLint: 65 warnings → 0**, by real fixes, with no `eslint-disable` and no config change.

## Evidence
| Check | Result |
|---|---|
| New suite 65W (23); full regression in each private copy (3,417 each) | PASS |
| Full regression after integration (129 suites) | **3,440 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / **0 problems** / 88 of 88 |
| Signed-in screens in a browser | **NOT_TESTED** (reviewed by code; portal pages need sign-in) |

## Remaining
- The server-side sandbox escrow simulator still names "ICICI Trusteeship" as the simulated trustee. It is not shown on any screen; rename it with the escrow-bank decision.
- Deepvue: sandbox address and sample responses awaited from Deepvue; the 65B DigiLocker and selfie screens were stopped by the owner.
