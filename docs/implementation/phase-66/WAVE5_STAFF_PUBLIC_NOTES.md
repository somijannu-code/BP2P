# UX-A — staff console, public site, sign-in (Phase 66 waves 4–5)
Base: aa1bcf2. Patch: _patches/ux-a.patch (32 files). Presentation/copy only — no API routes, lib logic,
permission or maker-checker logic, fetch URLs or payloads changed.

## Staff console
- AdminComponents: `adminLabel()` code→plain-words map (SIMULATED_SANDBOX_PROVIDER, SANDBOX_PENNY_DROP_MOCK,
  statuses, roles…) with humanizeCode fallback; AdminStatusBadge shows plain label (raw code in title tooltip);
  AdminSandboxBanner is a no-op (shell ribbon covers sandbox); AdminErrorState shows friendlyErrorMessage /
  "your role doesn't include this screen", "Try again"; AdminEmptyState uses shared EmptyState; breadcrumb root
  "Staff console"; description optional; larger title; stat values use `.money`.
- Overview: SQL captions replaced by plain descriptions; banner removed; sentence-case labels; audit table
  "When / Who / What happened / Record" with plain action labels.
- Identity checks (KYC): plain columns; Maker (Assign to me, Recommend approval) and Checker "(a different
  person)" (Approve, Reject) in separate columns; status filter in words; plain feedback. Payloads unchanged.
- All 24 admin pages: plain titles/descriptions/breadcrumbs (e.g. "Identity checks", "Disbursement desk",
  "Ready to disburse", "Complaints"); error titles "Couldn't load this screen"; friendlier empty-state titles;
  codes rendered via adminLabel in audit log, grievances, privacy, staff role picker, documents, disbursements,
  servicing; "Inspect →" → "Open"; "RBI Para 26 Exposure Headroom" → "Investment-limit headroom (across all
  P2P platforms)" (no fixed ₹50L figure: the applicable cap is ₹10L or ₹50L per lender).
## Public site + sign-in
- Landing: hero kept. How it works rewritten as two plain 4-step lists (removed claims not true in sandbox:
  "automated underwriting evaluates CIBIL score / assigns grade", "repays via NACH/e-Mandate"). Comparison
  table in plain questions ("Who picks the loan?"…), columns "On Bankscart" / "Auto-invest (not allowed, not
  offered)", paragraph references moved to one footnote line. Safeguards + FAQ in plain words; all limits kept
  (₹50k per lender per borrower, ₹10L borrower, ₹50L lender with CA certificate above ₹10L, 36 months), escrow,
  no guaranteed returns. Unused imports removed.
- Footer: three columns (Complaints / If we don't resolve it / Risk) keeping every GRO, timelines (48h own
  target, 30-day RBI limit), RBI Regional Office + RB-IOS 2021 details (portal, email, 14448 hours, CRPC
  address), risk notice and Model A statement; paragraph refs in one bottom line.
- Home (`src/app/page.tsx`): blocking dark "Loading Bankscart…" loader removed; public page renders at once,
  signed-in redirect still runs (same /api/v1/auth/session + resolvePostLoginRedirect).
- Header: section link "Model A" → "You choose".
- Login: brand-blue button/focus/icons; two-step screen names the account as a•••@domain; 429 message plain.
  Kept 'Email or password is incorrect.', MFA_REQUIRED/totpCode, resolvePostLoginRedirect (57.3 asserts).
## Tests
- tests/phase-16: the comparison-table header assertion 'Bankscart (Model A Enforced)' is old copy → now
  asserts 'On Bankscart' and 'not allowed, not offered' (same intent: Bankscart column, auto-invest refused).
- Ran (each alone): Phase 16 21/0, Phase 21 65/0, Phase 57 157/0, Phase 59 43/0, Phase 62 17/0, Phase 63 17/0,
  Phase 65F 36/0, Phase 65H 45/0, Phase 65K 42/0, Phase 65L 41/0, Phase 65Q 44/0, Phase 66 10/0,
  "Phase 65X" matched no suite (0). tsc clean; ESLint 0 problems.
## Left alone (out of scope)
- Server-provided notice text (KYC providerNotice, loans esignAndEscrowNotice, compliance/privacy boundary
  notices) — comes from API routes.
- KYC maker/checker buttons still send pre-filled notes ("KYC verified via review." etc.) — a payload/logic
  change (needs typed notes like 65F), flagged for a follow-up.
- src/app/agreements/[id] only renders LoanAgreementManagementConsole (components/agreements, not in scope).
- Not visually checked (browser pane reserved for parent).
