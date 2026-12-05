# Phase 57 — Integrity Closure (57.1 CI Repair, 57.2 Legacy Route Decommissioning)

**Date:** 2026-12-05 (IST)  **Branch:** `phase-57/integrity-closure` (from `8b98c9a`)
**Scope authorised by owner:** plan and start building; run locally. No push, no Neon writes, no production actions.

## 57.1 — GitHub Actions workflow and test tooling

| Item | Before | After |
|---|---|---|
| `ci.yml` YAML validity | INVALID — `mapping values are not allowed here` (line 30, col 21) from unquoted `- name: Gate N: …` | VALID (PyYAML parse); triggers `push`, `pull_request`, `workflow_dispatch`; 9 steps |
| Node version in CI | 20 | 22 (matches local) |
| Audit gate | `npm audit --audit-level=high \|\| true` (could never fail) | `npm audit --omit=dev --audit-level=high` (fails on high/critical production vulns) |
| Test runner | `npx tsx` (undeclared, downloaded at run time) | `tsx ^4.23.15` declared devDependency; `npm test` = `tsx tests/run-all-tests.ts` |
| `test:phase3/5/6` | ts-node CommonJS (fails TS5095) | alias `npm test` |
| Lockfile | — | Additive only: `tsx`, `esbuild` + platform optional packages; 0 removed, 0 version changes |

Root-cause correction: Phase 56.6/56.7 attributed the 0-job Actions failures to GitHub billing/dispatch. The invalid workflow file fully explains the symptoms (0 s, `jobs: []`, HTTP 422 on dispatch). Billing was not separately inspected. **CI has still not executed** — requires pushing this branch (owner approval).

Gate 4 (`scripts/verify-backup-restore.ts`) executed locally without `DATABASE_URL` (PGlite): exit 0, "BACKUP & RESTORE INTEGRITY CONFIRMED".

## 57.2 — Legacy SQLite prototype routes decommissioned

New module `src/lib/legacy/decommissioned-route.ts` (no `@/lib/db` import). All methods (GET/POST/PUT/PATCH/DELETE) on these routes now return **HTTP 410** `LEGACY_PROTOTYPE_ROUTE_DECOMMISSIONED`, with an audit log entry `LEGACY_PROTOTYPE_ROUTE_BLOCKED` and the governed replacement:

| Route | Previous behaviour | Governed replacement |
|---|---|---|
| `/api/escrow/deposit` | Unauthenticated wallet credit, instant `COMPLETED` | None (no customer wallets; trustee escrow, sandbox) |
| `/api/escrow/withdraw` | Unauthenticated wallet debit, instant `COMPLETED` | None (trustee escrow, sandbox) |
| `/api/marketplace/fund` | Unauthenticated direct funding from wallet | `/api/v1/lender/commitments` |
| `/api/borrower/apply` | Unauthenticated SQLite loan listing | `/api/v1/loan-requests` |
| `/api/kyc/verify` | Unauthenticated "verified" flag | `/api/v1/onboarding/verification/*` |
| `/api/simulate/monthly-cycle` | Unauthenticated EMI simulation | `/api/v1/servicing/payments/simulate` |
| `/api/pin` | PIN lock (seed PIN 1234) | `/api/v1/auth/*` (TOTP MFA) |
| `/api/state` | SQLite state when authenticated (401 otherwise) | `/api/v1/auth/session` + v1 portals |

Remaining `@/lib/db` importer: `/api/role/switch` only (already 403 outside an authorised dev flag). `lendenclub_p2p.db` untouched (SHA-256 `bbf34ee2…66b5`, unchanged).

UI impact: `P2PContext` already treats non-success responses as "no data", so the legacy dashboard at `/` renders with zero balances and its Deposit/Withdraw/Simulate buttons show an error notification. No crash observed in the browser (localhost:3000, 2026-12-05).

## Tests

New suite `tests/phase-57/ci-and-legacy-decommission.test.ts` (registered in `run-all-tests.ts`), 92 assertions: workflow syntax guard, gate presence, audit gate, tsx declaration, 8 routes × 5 methods → 410, no SQLite imports, registry completeness, Model A 403 guards intact.

Updated: `tests/phase-13/staging-auth-and-security.test.ts` Auth 11 — `/api/state` expectation changed 401 → **410** (stricter: now denies every caller), still asserts no cookie issued, plus `success:false` and the decommission code.

| Check (Linux VM, `DATABASE_URL`/`REDIS_URL` unset) | Time (UTC) | Exit | Result |
|---|---|---|---|
| Baseline `tsx tests/run-all-tests.ts` (before changes) | 09:5x | 0 | 2,239 passed / 0 failed — PASS |
| `tsc --noEmit` | 10:06 | 0 | PASS |
| `npm run lint` | 10:05 | 0 | 0 errors, 13 warnings (unchanged) — PASS |
| `tsx tests/run-all-tests.ts` (after) | 10:06 | 0 | **2,331 passed / 0 failed** — PASS |
| `npm run build` | — | — | NOT_TESTED (would overwrite `.next` used by the owner's running dev server; CI Gate 5 covers it) |
| GitHub Actions | — | — | NOT_TESTED (branch not pushed) |

## Findings carried forward

1. The home page `/` defaults to the legacy LENDER dashboard for anonymous visitors (`P2PContext` default role `LENDER`). The governed public landing with sign-up / sign-in lives at `/?role=PUBLIC`. → Phase 57.3: make `/` session-aware (anonymous → public landing; signed-in → `/lender`, `/borrower`, `/admin`) and retire the legacy dashboard components.
2. The legacy dashboard displays "Weighted IRR: ~12.8% p.a." — a return figure not derived from the ledger; review against AGENTS.md rule 4 (no promised returns) when retiring it.

## Rollback

Revert the Phase 57 commit on `phase-57/integrity-closure`. No database, environment, flag or infrastructure changes were made. `FINANCIAL_ENVIRONMENT=sandbox`; all 11 `LIVE_*_ENABLED=false`.

---

## 57.3 — Session-aware home page, sign-in page, portal guard

| Change | Detail |
|---|---|
| `src/lib/auth/portal-routing.ts` (new) | Role → portal (`LENDER`→`/lender`, `BORROWER`→`/borrower`, 11 staff roles→`/admin`); `?next=` allow-list; `resolvePostLoginRedirect` forbids cross-portal escalation |
| `src/app/login/` (new) | Email + password → TOTP step on `MFA_REQUIRED`; generic credential error (no account enumeration); already-signed-in users are forwarded. Fixes the previously broken `/login` links in `AdminAppShell` and borrower settings (404 before) |
| `src/middleware.ts` | Signed-out GET/HEAD to `/lender`, `/borrower`, `/admin`, `/agreements` → 307 `/login?next=…` (no-store). UX guard only — APIs still verify signature + revocation |
| `src/app/page.tsx` | Signed-in users → own portal; signed-out visitors always see the PUBLIC site. Header persona buttons → `/login?next=<portal>`. `?role=` no longer switches an anonymous persona. The legacy prototype dashboard (incl. the unbacked "~12.8% IRR" figure) is no longer reachable from `/` |

Browser verification (localhost:3000, owner's dev server, 2026-12-05): `/lender/marketplace` signed-out → `/login?next=%2Flender%2Fmarketplace`; `/` renders the public landing; header "Lender" → `/login?next=%2Flender`. No test sign-ins were submitted (each attempt writes an audit row to the Neon sandbox).

Tests: `tests/phase-57/portal-routing-and-login.test.ts`, 65 assertions (role mapping, 15 open-redirect payloads, no cross-portal escalation, middleware 307/pass-through/API/look-alike cases, sign-in page MFA + generic error). Full regression **2,396 passed / 0 failed** (10:16 UTC); `tsc` exit 0; lint 0 errors / 13 warnings.

Remaining from 57: the legacy `P2PContext` still calls `/api/state` (now 410) on page load — harmless console noise, removed with the legacy UI layer in Phase 62.
