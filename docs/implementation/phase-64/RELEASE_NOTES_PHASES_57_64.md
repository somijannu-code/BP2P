# Release Notes — Phases 57–64 (staging candidate)

Sandbox only. No live financial operation is enabled by this release.

## Security fixes
| Severity | Fix | Phase |
|---|---|---|
| Critical | Account takeover via public registration (`participantId` from the request body; no uniqueness) — route ignores it, service refuses linked customers, DB enforces one login per customer (migration 041) | 62 |
| High | Maker-checker bypass in the compliance case decision route | 59 |
| High | Operations makers could resolve underwriting manual reviews and publish/pause listings | 63 |
| High | Revoked sessions accepted until expiry on ~half the API (signature-only checks) | 61, 63 |
| High | Sign-up issued an unrevocable session | 63 |
| High | Legacy unauthenticated prototype wallet/escrow routes | 57 |
| Medium | Script CSP allowed `unsafe-inline`/`unsafe-eval` → per-request nonce + `strict-dynamic` | 63 |
| Medium | 9 servicing routes attributed actions to user id 1 when the session lacked an id | 61 |
| Medium | Authorization failures returned 400/500 instead of 401/403 | 60, 61, 63 |
| Medium | Developer persona switch could mint any role | 62 |

## Data integrity / honesty fixes
- No fabricated customer data: registration no longer invents borrower credit profiles or ₹1,00,000 lender balances; participants start `PENDING_VERIFICATION` (62).
- KYC badge comes from the KYC record only (62). Fabricated KYC result screen removed (58).
- Borrower settings no longer claims to save preferences that are not stored; eligibility self-check labelled indicative (62).
- Customer-facing screens never reveal AML screening outcomes (PMLA tipping-off) (58).

## Features (sandbox)
- KYC identity from PAN + Aadhaar e-document (DigiLocker, voluntary) + live photo; straight-through or maker-checker review (58).
- Model A lender commitment end-to-end, including withdrawal (59) — proven on the Neon sandbox.
- Loan formation → agreement → hash-bound acceptances → pre-disbursement readiness; disbursement stays locked (60).
- Servicing: repayment schedule, simulated EMIs with exact pro-rata lender attribution, checker-only reversal, DPD (61).
- Daily delinquency job at 00:15 IST with one claimed run per business date (64).
- Staging release preflight (secret-free) and runbook (64).

## Breaking / behavioural changes
| Change | Impact |
|---|---|
| All sessions must exist server-side (every environment) | Normal sign-ins unaffected; sessions created by sign-up before this release (untracked) stop working — those users sign in again |
| `POST /api/v1/auth/register` → **410** | Use `POST /api/v1/onboarding/register` (requires `termsAccepted` and `privacyAccepted`) |
| Privileged role self-registration → **403** `PRIVILEGED_SELF_REGISTRATION_FORBIDDEN` (was 400) | Clients should treat as refused |
| `POST /api/role/switch` → always 403 | Use real accounts |
| Every page is request-rendered (CSP nonces) | No functional change; static assets still cached |
| Prototype UI (P2PContext, SQLite) removed | `lendenclub_p2p.db` file kept, no longer read by the app |

## Migrations
040 identity verification (applied on Neon) · **041** one login per customer · **042** scheduled job runs. Forward-only; apply with `scripts/ops/neon-migrate-with-backup.ts`.

## Verification (local, 2026-12-05)
106 test suites, 2,703 assertions, 0 failed · `tsc` clean · ESLint 0 errors · `next build` 85/85 · `npm audit` 0 vulnerabilities (prod + dev). GitHub Actions: not yet run (branch not pushed).

## Known limitations / not in this release
Live provider integrations (65), disbursement anchoring of the schedule's first due date (65), escrow payout crediting (65), notification preference storage, 78 `set-state-in-effect` refactors (warnings), ESLint 10, browser-level CSP verification (owner check in runbook §5).
