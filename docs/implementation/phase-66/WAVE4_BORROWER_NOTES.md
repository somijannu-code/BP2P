# UX-B — Phase 66 wave 4, borrower screens (base aa1bcf2)

Patch: $HOME/_patches/ux-b.patch — 19 files, +663 / −1120. Presentation and copy only: no API routes, lib/, fetch URLs or
payloads changed; no Model A or safety behaviour changed. No tests changed.

## Shared
- BorrowerComponents: ink/rule/brand tokens, no shadows; breadcrumb root "Home"; plain status labels (In review, More
  information needed, Approved, Not approved; humanizeCode fallback); KYC pill "Identity verified / Verification in progress /
  Verify your identity"; stepper labels wrap (no truncate), 7-column at lg; headings h2; ErrorState "We couldn't load this",
  role=alert; upload copy ("Uploading…", "stored encrypted").
- BorrowerEmiPaymentsPanel: heading/button restyle only (tested strings kept).
- BorrowerOnboardingWizard: plain title/steps; Model A badge removed; consent labels rewritten as plain first-person
  sentences that keep every purpose and legal reference (DPDP, CKYC, NSDL, IMPS penny drop, CICRA 2005, Model A listing).

## Screens
- /borrower: leads with "Next step" (button named for the action); money summary only when a loan exists (Money component);
  4 duplicate quick-link tiles and long Model A footnote removed (one-line risk note kept); EmptyStates; "Hello, {first name}"
  via formatPersonName (fixes ALL-CAPS names).
- /borrower/kyc: removed client-side "Verify PAN / Run penny-drop / Query CERSAI" buttons that only flipped local state and
  pretended a check ran; status now from the server only; one honesty line; provider detail in RulesDisclosure; link to
  /borrower/onboarding kept.
- /borrower/support: "Raise a request" form first (labelled fields, required); "Your requests"; Grievance Redressal Officer
  block with all details (email/phone pending, 30 days, 48 h internal target, RB-IOS contingency) + "Regulatory status"
  RulesDisclosure; FAQs rewritten in plain language, same facts.
- /borrower/apply: step labels shortened (Amount, About you, Employment, Existing EMIs, Documents, Review, Declarations);
  section titles/descriptions plain; purpose/employment option LABELS plain (option values unchanged); Model A disclosure kept
  in plain words.
- /borrower/applications (+ [id]): plain copy, filter labels, Nothing-matches vs No-applications empty state; detail page no
  longer shows "Verified / CIBIL" when there is no score or "(Approved)" next to a score — now "Not checked yet" / the score;
  "Grade X" / "Not assessed yet".
- /borrower/offers: renamed "Lender commitments"; Model A explainer moved into RulesDisclosure; plain statuses.
- /borrower/loans (+ [id]): removed fabricated "Standard (0 DPD) / No overdue defaults" card — now "Overdue loans" computed
  from each loan's dpd_bucket; summary only when loans exist; removed fabricated 14% fallback interest rate.
- /borrower/repayments: title "Pay EMI"; removed hard-coded "0 Days Past Due" — overdue EMI count from data; duplicate
  sandbox banner folded into one sentence; table headers/status humanised.
- agreements, documents (overclaiming "Hardware-Grade Envelope Encryption" banner removed), notifications, eligibility,
  profile, settings: plain titles/descriptions/buttons; font-mono removed from non-input text.
- settings: consent list showed hard-coded "Active Consent / Affirmed / Active" pills not read from any record — pills removed,
  section is now "Consents we ask for" (explanation only).

## Tests kept (not edited)
Phase 19.1 asserts exact regulatory phrases. Kept verbatim in the UI: 'Pending Board Appointment upon CoR Grant',
'Max 30 Days (RBI Para 51)', 'Contingent on CoR Grant & RBI Notification (Para 53)' (support "Regulatory status"),
'Pre-Registration Notice', 'Simulated (Sandbox)', 'Validated (Sandbox)', 'release blocker' (KYC), 'sandbox payment simulation'
(repayments).

## Verification (ws-ux-b)
tsc clean; eslint src 0 problems. Suites: Phase 19 156/0 · 57 157/0 · 58 105/0 · 62 17/0 · 65K 42/0 · 65P 36/0 · 65R 11/0 ·
65T 36/0 · 65U 39/0 · 65V 7/0 · 65N 8/0 · 65J 44/0 · 66 10/0. Full regression and build not run.

## Left alone / open
- KycOutcomePanel (shared with lender) not edited: shows fullLegalName as stored (possibly ALL CAPS) — apply formatPersonName centrally.
- Support POST to /api/v1/compliance/grievances sends no CSRF header (pre-existing; fetch not changed per scope) — verify it works in the browser.
- Settings consent list is explanatory only; real per-user consent records are not shown (needs an API).
- KYC per-check status derives from the overall KYC status (as before); per-check server data does not exist.
