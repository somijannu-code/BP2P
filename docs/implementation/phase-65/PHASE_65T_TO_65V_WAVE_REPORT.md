# Phases 65T–65V — Third Parallel Wave

**Date:** 2026-12-08 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
Three workstreams were built in private copies based on `fc2931a` and integrated centrally. They changed no common files; the combined regression confirmed the new gates don't conflict.

| Phase | Delivered |
|---|---|
| 65T | **Borrower consent for identity disclosure** (closes F65-27). The server holds a versioned consent text. `GET` / `POST` / `DELETE /api/v1/borrower/consents/identity-disclosure` let a borrower see, give or withdraw only their own consent; changes need CSRF and are audit-logged. Listing **creation and publication are refused** (409 `BORROWER_DISCLOSURE_CONSENT_REQUIRED`) without GRANTED consent. A consent panel with an unticked box appears in borrower settings and on applications past DRAFT; withdrawal is confirmed and its effect explained |
| 65U | **No fabricated credit data** (closes F65-28). Listing publication requires a real underwriting assessment (`UNDERWRITING_ASSESSMENT_REQUIRED`, new eligibility gate GATE-UW-001). Removed fallbacks: score 750, GRADE_B, MODERATE_RISK, the ₹50k–75k income bracket and the default income. Old rows are not rewritten: at read time, score, grade, category and income appear only when a scored assessment is linked, together with the assessment id and date; otherwise screens show "Not assessed". The borrower profile API no longer returns placeholder PAN, Aadhaar or bureau values |
| 65V | **Loan form saves the financial profile** (closes F65-29). Saved through the underwriting profile API: own record only, whole paise, CSRF, server errors shown. The other-P2P declaration can't be set here. **Fabricated default form values removed** (₹75,000 income, 3 years' experience, ₹25,000 expenses). Review step labelled "Self-declared — not yet verified", with edit and no approval prediction |

## Evidence
| Check | Result |
|---|---|
| New suites: 65T 36, 65U 39, 65V 7; focused re-runs by the workstreams (65P, Phase 19, 20.x, 21, 60, 65C, 65R, marketplace, DPDP) | PASS |
| Full regression after integration (128 suites) | **3,417 passed, 0 failed** |
| `tsc` / ESLint / `next build` | PASS / 0 errors (65 warnings) / 88 of 88 |

## Findings
| # | Finding | Severity |
|---|---|---|
| F65-33 | The general onboarding consent route accepts consent text from the client and has no CSRF check | **High** |
| F65-34 | The "latest consent" lookup orders only by creation time (no tiebreak) | Low |
| F65-35 | Withdrawing disclosure consent doesn't take down existing listings | Medium |
| F65-36 | Listings from the older publish route show "Not assessed" even with a real evaluation (that route links a different table); UAT-seeded listings likewise | Medium |
| F65-37 | A draft created before the profile is saved stays unlinked; saving the profile again clears the other-P2P declaration until the next submission; gross income and individual loans aren't collected | Medium |
