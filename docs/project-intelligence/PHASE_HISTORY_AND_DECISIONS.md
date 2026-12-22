# Phase History and Decisions

Updated 22 Dec 2026 (HEAD `3f3e2a1`, branch `phase-57/integrity-closure`). Source: git history and this repository's tests. Earlier history is condensed; Phases 57–79 are listed in detail.

## 1. Origin and Phases 1–56 (condensed)

| Dates | Phases | Summary |
|---|---|---|
| 11-16 | 1–8 | SQLite/React prototype (LenDenClub-style) replaced by PostgreSQL as the ledger (BIGINT paise, double entry). Origination, underwriting, **manual marketplace (Model A)**, sandbox escrow/eSign/collections, servicing, onboarding, KYC/AML, consent, maker-checker |
| 11-17/20 | 9–17 | Security hardening, staging UAT, retail marketplace, exposure caps, signed auth, MFA/CSRF, encrypted DR, OIDC, Fineract client, rebrand to **Bankscart**, onboarding state machine |
| 11-20/26 | 18–26 | KYC/PAN/bank/CKYC foundation, underwriting rule engine, loan requests, listing, **Model A commitments**, CA certificate, loan formation, agreements, repayment schedules, delinquency, reconciliation; borrower, lender and staff portals |
| 12-03/05 | 24-privacy … 56.7 | DPDP rights, durable evidence storage, HTTPS prep, Redis, APP_ENV vs financial environment split, Neon/Upstash, Next.js 16.5, OCI recovery, DR orchestrator, 21-category regulatory evidence registry, OCI IaC (never applied); go/no-go **NO-GO** |

## 2. Phases 57–79 (5–22 Dec 2026)

| Dates | Phase / commit | What changed |
|---|---|---|
| 12-05 | 57–64 | Integrity closure; KYC identity from PAN + Aadhaar (ADR-001, migration 040); commitment → loan formation E2E; agreements and pre-disbursement; servicing E2E; registration account-takeover fix; prototype retired; tracked sessions, exact roles, nonce CSP; staging prep (no deploy) |
| 12-06/07 | 65A–65O | Provider-call layer; sandbox disbursement; lender pay-in to Lenders' Escrow with T+1 refunds; disbursement desk; balanced immutable escrow GL; escrow reconciliation; unknown-status transfer safety; borrower repayments into Borrowers' Escrow and payouts; Pay EMI; part-payments; early-payoff quote (payment awaits policy); notification preferences; legacy code retired |
| 12-07/09 | 65P–65Z.1 | Sandbox accounts seeder; RBI borrower-identity disclosure with consent; no fabricated credit scores; declarations; Digio adapter (off); Deepvue adapter aligned with vendor docs |
| 12-11/12 | 66–69 | Customer-safe errors; shared design system and portal shell; plain language; Deepvue live PAN Basic, penny drop, device intelligence, hosted workflow; one-tick consent with terms popup |
| 12-12 | journey fixes | Borrower application could never be submitted (fixed); underwriting review, listing screens, loan formation, agreement draft, lender payouts, end-of-loan closure + NOC |
| 12-18 | 70–72 | Account emails via provider (or honest NOT_CONFIGURED); no invented values; draft pricing policy; India dates; DigiLocker Aadhaar + selfie/face match via Deepvue (057); scheduled-jobs endpoint, UN sanctions refresh (058), alerts; CI YAML fixed — CI now runs |
| 12-20 | 73 (`850e196`, `7ae2568`) | Competitor research (LenDenClub, Faircent, Lendbox, IndiaP2P; RBI Aug-2024 circular). Lifecycle notifications (059), KFS before signing and 3-day cooling-off exit with maker-checker settlement (060, 061), lender orders/portfolio/statements/interest certificate, marketplace filters and insights, public portfolio performance |
| 12-20 | 74 (`483e220`) | 14-day funding window + LISTING_EXPIRY, EMI day 1–10, draft penal charge (disclosed, not levied) (062); help centre; month-end snapshots; maker-checker NPA write-off (063); polish |
| 12-21 | 75–76 (`3d72ec8`…`b8096e0`) | Hindi language support (065); deadline extension and write-off recovery, pay-in T+1 (064); one rupee formatter; migration-script race fix (`2fa7c7f`) |
| 12-21 | 77 (`771d497`) | Route authorisation matrix for every API route (`docs/security/ROUTE_AUTH_MATRIX.md`) with gap fixes and runtime refusal probes |
| 12-21 | 78 (`eb26745`) | Full review fixes: secrets fail closed (no hard-coded fallbacks), vault rekey script, `.env.example` parity, RBAC unknown → 500, DATE columns read as India day, borrower/lender figures from the loan book, exposure rule shared by UI and caps, paise everywhere |
| 12-22 | 79 (`3f3e2a1`) | Staff menus follow API rules, Reports figures, uncalled routes classified (4 retired, 410), direct tests for untested modules, KYC file bytes stored encrypted (066), pluggable ClamAV scan, PDFs (agreement, NOC, interest certificate, statement) |

## 3. Key decisions (preserve unless the owner authorises a change)

1. **Model A only.** Lenders discover and choose each listing; each commitment is an explicit action. No FMPP, auto-invest, pools, auto-allocation or reinvest. Enforced by refusal stubs (`fmpp/invest`, `marketplace/pools`, legacy `lender/investments/*`).
2. **PostgreSQL is authoritative**; money in integer paise; immutable journals with compensating entries.
3. **Sandbox only.** `FINANCIAL_ENVIRONMENT=sandbox`; 11 `LIVE_*_ENABLED=false` (ESCROW, DISBURSEMENT, COLLECTIONS, ESIGN, FINERACT_POSTING, AADHAAR_KYC, PAN_VERIFICATION, BUREAU_PULL, SANCTIONS_SCREENING, CKYCR, REGULATORY_REPORTING). Live money paths blocked by `FinancialExecutionGate` and by having no live adapters (423).
4. **APP_ENV ≠ financial environment.** Production infra mode never unlocks money movement.
5. **Simulated KYC and provisional policy prohibited in production** (`BANKSCART_POLICY_2025_V1` provisional).
6. **Dual escrow via a bank-promoted trustee, T+1.** No customer wallets.
7. **Fail-closed evidence registry.** No category VERIFIED without reviewer, hash and inspection timestamp.
8. **CRM isolation.** `crm-server`, `subnet-crm-server` untouched.
9. **No invented values** (scores, net worth, reviewer notes, institutions, contacts). Missing data → manual review or honest "not configured".
10. **Draft policies are labelled** `DRAFT_PENDING_BOARD_APPROVAL` and never levied (pricing grid, funding window, penal charge, extension cap); prepayment payment blocked until a policy exists.
11. **Secrets fail closed** outside tests; no fallback keys in source.
12. **English is authoritative** for legal text; Hindi is a convenience translation shown beneath.
13. **Exposure caps** count full commitments not yet paid out, the lender's outstanding principal on paid-out loans, and nothing on closed/written-off loans — same rule on screen and at commitment time (compliance to confirm this reading).
