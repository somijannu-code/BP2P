# UX-L — Phase 66 wave 4, lender screens (base aa1bcf2)

Patch: _patches/ux-l.patch — 22 files, +1000/−1034. Scope only: src/app/lender/**/page.tsx, src/components/lender/** (not LenderAppShell), LenderOnboardingWizard.tsx. No API routes, lib/ logic, fetch URLs or payloads changed. Model A untouched: no auto-invest/matching; the four declarations in the commitment modal (headings, statements, unticked start, all-four gate) are verbatim.

## Shared (LenderComponents.tsx)
- Page header: breadcrumb root "Home", ink tokens. Stat card: no gradient, `money` figures.
- Badges: "Waiting for your confirmation", "Active loan", humanizeCode fallback; grades "lowest/low/moderate/higher risk" (removed "High Yield"/"Prime" promotional wording); KYC "Identity verified / Identity check needed".
- ModelABanner rewritten to one plain statement ("You choose this loan yourself. Nothing is invested automatically, money is never pooled, and Bankscart does not guarantee repayment. Your principal is at risk.").
- Exposure meter: "Your P2P lending limit", "₹x lakh of ₹y lakh used", "Up to ₹50,000 per borrower", certificate link in words (numbers unchanged).
- LenderEmptyState delegates to shared EmptyState; error state "Couldn't load this page / Try again".

## Per screen
- All pages: repeated ModelABanner removed (kept once on loan detail where the lender commits); repayments and statements sandbox banners removed (shell ribbon covers it); headers/breadcrumbs/empty/error titles rewritten in plain language; "Failed to …" fallbacks → "Couldn't … Please try again."; raw `err.message` setters → friendlyErrorMessage (5 files).
- Home: hero "You can still lend" (Money, remainingHeadroomPaise) + "Browse N open loans" / "See my limits"; pending actions as "Waiting for you"; stat cards only when there is portfolio data; ₹ on all figures (formatRupees had none); name via formatPersonName. **Removed invented fallbacks** `loan_tenure_months || 24`, `annual_interest_rate_bps || 1400`.
- Browse loans: plain header/filters (labels linked to inputs); empty state distinguishes "No loans are open for funding right now" vs filtered "No loans match these filters" (+Clear filters); cards use Money, "% a year", "still needed"; buttons "See details and key facts" / "Fund this loan".
- Loan detail: "Key facts" as <dl>; **removed fabricated `borrowerIndustry || 'Verified Salaried / Services'`** (→ "Not disclosed") and **default tenure 24** (→ "Not available"); "Fund this loan"; privacy line in plain words (para 46/DPDP kept).
- Commitment modal: title "Fund this loan", steps Loan/Amount/Returns/Declarations/Done, plain labels, "Commit ₹X" button, "Commitment recorded" result; custom declaration checkboxes now role=checkbox, aria-checked, keyboard (Space/Enter) — state/gating logic unchanged.
- Limits: hero remaining limit; breakdown as <dl>; RBI rules (₹10,00,000 / ₹50,00,000 / ₹50,000, paras 26/28, config source, CoR note) moved verbatim-in-substance into RulesDisclosure with exact numbers; **net-worth input no longer pre-filled with ₹55,00,000**; plain CA form labels.
- Identity check: plain pillar names; "Pre-Registration Sandbox Notice" and "Verified (Simulated Sandbox)" kept visible (truthfulness tests); button "Start identity check"/"Update my details".
- Profile: verified details with formatPersonName/humanizeCode; labelled inputs; risk appetite explicitly "never picks or funds loans for you".
- Commitments portfolio: Model A card removed, plain table headers, EmptyState, withdrawal dialog plain.
- Analytics/investments/repayments/statements/documents/notifications/support/settings: jargon replaced ("DPD" → "N days overdue / On time", "pro-rata attribution" → "your share"); grievance officer/30-day/ombudsman content kept, reworded.
- Onboarding wizard: **fixed raw LaTeX shown to users** ("$\ge ₹50,00,000$"); plain labels; "Planned Investment on Bankscart (₹)" kept (Phase 16 test); consent labels and risk declaration text unchanged.

## Tests
No test files changed. Checked strings asserted by tests (kyc sandbox labels, verificationPillars, /lender/onboarding link, wizard label, no fabricated grade/income) are preserved.
Results (TEST_FILTER, all EXIT 0, 0 failed): Phase 20 94 · Phase 57 157 · Phase 62 17 · Phase 65D 41 · Phase 65E 41 · Phase 65J 44 · Phase 65K 42 · Phase 65P 36 · Phase 65T 36 · Phase 65U 39 · Phase 65W 23 · Phase 66 10 · plus Phase 58 105 · Phase 16 21. tsc clean; ESLint src clean. Full regression/build not run (per brief).

## Left alone
- Declaration texts in commitment modal and agreement acceptance text; onboarding consent labels; CSV export codes in statements.
- font-mono kept only on IDs and hashes.
- Unused lucide imports in a few pages (lint does not flag them).
