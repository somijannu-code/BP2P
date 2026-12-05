# Phase 63 — Security Hardening

**Date:** 2026-12-05 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`

## 1. Outcome

| Area | Before | After | Evidence |
|---|---|---|---|
| Session verification | 75 routes + borrower/lender portal helpers checked the token **signature only** (revoked sessions accepted until expiry) | All server code uses `extractAuthVerified` (93 call sites, 77 files); only `rbac.ts` itself uses the signature-only primitive | 63.9 |
| Sessionless tokens | Accepted everywhere (no session id ⇒ no revocation check) | Refused outside `APP_ENV/NODE_ENV=test`; a token must map to a live `auth_sessions` row | 63.1–63.3 |
| Sign-up session | `/api/v1/onboarding/register` issued a 1-hour token with **no server session** — could not be revoked, even by signing out | `issueTrackedSession` (same model as login, audited `SESSION_ISSUED`); logout revokes it | 63.4–63.6 |
| Maker/checker on admin decisions | `requireRole` admitted **any** operations role: an **operations maker could resolve underwriting manual reviews and publish/pause/resume listings** (services do not re-check the role) | `requireExactRole` on admin tasks, marketplace, operations stats, integrations, underwriting evaluation | 63.7–63.8 |
| Email-verification refusals | 13 routes returned 400 for `EMAIL_VERIFICATION_REQUIRED` | 403 | Phase 17.1 §1.3 |
| Content-Security-Policy | `script-src 'self' 'unsafe-inline' 'unsafe-eval'` | Per-request nonce + `'strict-dynamic'`; no `unsafe-inline`/`unsafe-eval` for scripts (eval only in local dev); `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `connect-src 'self'` | 63.11–63.15; production server: every `<script>` carries the per-request nonce (login 11/11, home 12/12; nonce differs per request) |
| Dependencies | prod 0; dev 9 (4 high, 5 moderate) | **`npm audit`: 0 vulnerabilities (prod + dev)** | ESLint 8 → 9 with `eslint-config-next` 16.5 (flat config); `redis-memory-server` 0.18 (patched `tar`) |

## 2. Verification

| Check | Result |
|---|---|
| Phase 63 suite | 16/16 PASS |
| Full regression (105 suites, contiguous shards) | **2,692 passed, 0 failed** |
| `tsc --noEmit` | PASS |
| `npm run lint` (ESLint 9) | 0 errors, 96 warnings |
| `next build --webpack` | PASS, 85/85 pages (scratch copy without `.env.local`) |
| Nonce CSP on a running production server (`next start`) | PASS (curl-level: header + every script tag) |
| CSP in a real browser (console free of CSP violations) | **NOT_TESTED** — owner check recommended |
| GitHub Actions | NOT_TESTED — branch not pushed |

## 3. Decisions

- **Test-mode leniency for sessionless tokens** is limited to `APP_ENV/NODE_ENV=test` because 23 legacy suites mint tokens directly. Real environments (development, staging, production) are strict. Nine suites that hit revocation-checked routes now use `tests/helpers/tracked-session.ts`, which records a real `auth_sessions` row.
- **ESLint 9, not 10:** Next's own lint plugins (import, jsx-a11y, react) declare ESLint ≤ 9; ESLint 10 produced invalid peers that would break `npm ci`. ESLint 9 is upstream end-of-life — revisit when `eslint-config-next` supports 10.
- **`react-hooks/set-state-in-effect` = warning:** 78 existing data-loading effects; a render-performance rule introduced by the plugin upgrade, not a correctness/security rule. The 5 `react-hooks/immutability` errors (effect calling a function declared later) were fixed.
- **`style-src 'unsafe-inline'` kept** (Tailwind/React style attributes; styles cannot execute script).
- **Every page is now request-rendered** (required for per-request nonces). Acceptable for an authenticated financial app; static assets remain cached.
- **`/api/v1/auth/register` vs `/api/v1/onboarding/register` not merged:** response contracts differ (status codes for privileged-role attempts); the route is safe after Phase 62. Deferred.
- **`borrower/applications` keeps `requireRole`:** it deliberately lets operations create drafts on a borrower's behalf, with its own BOLA check.

## 4. Carried forward

| # | Item | Phase |
|---|---|---|
| F63-1 | Migrate 23 legacy suites off hand-minted tokens; then remove test-mode leniency | 64 |
| F63-2 | Refactor 78 `set-state-in-effect` sites (loading flags) | 64 |
| F63-3 | Merge public registration routes | 64 |
| F63-4 | ESLint 10 when `eslint-config-next` supports it | 64+ |
| F63-5 | Browser CSP verification on staging; consider `report-to` endpoint for CSP violation reports | 64 |
| F62-2 | Orphaned real-API components from the old home page | 64 |

## 5. Owner actions
1. Open the app locally (`npm run dev`), sign in to each portal and check the browser console for CSP violations.
2. Apply migration 041 if not yet done; run Phase 60/61 Neon UAT scripts; push the branch.
