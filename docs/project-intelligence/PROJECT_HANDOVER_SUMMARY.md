# Project Handover Summary: Bankscart P2P

**For:** the next senior engineer. **As of:** 2026-12-05, branch `phase-56.4/environment-enablement` @ `8b98c9a`.

## What this is

Bankscart is an Indian RBI NBFC-P2P lending platform. It runs on Next.js 16 + TypeScript, with PostgreSQL (Neon in the cloud, PGlite in tests) and Redis (Upstash). The operating model is **Model A only**: each lender picks each listing manually, with no auto-invest or pools. Everything runs in sandbox. All 11 `LIVE_*_ENABLED` flags are false and `FINANCIAL_ENVIRONMENT=sandbox`. Production readiness is **NO-GO**.

## How it was built

There have been 56+ AI-driven phases since 2026-11-16, with 142 commits and about 1,370 markdown reports.

- **Phases 3–26:** the core domain.
- **Phases 19–21:** the portals.
- **Phases 27–56.7:** mostly infrastructure, operations and reporting.

Many "closure" phases re-verify earlier work, so trust code and execution over reports.

## Where things are

| Area | Location |
|---|---|
| API | `src/app/api/v1/**` (146 routes). Ignore the non-v1 legacy routes |
| Domain logic | `src/lib/<domain>/*` |
| Database | `src/db/migrations/001–039` (forward-only, checksummed); `src/db/client.ts` |
| Safety gates | `src/lib/safety/*`, `src/lib/compliance/eligibility/*`, `src/config/environment.ts` |
| Rules for engineers and agents | `AGENTS.md` (read it first) |
| Latest reports | `docs/implementation/phase-56.7/` |
| Project intelligence | `docs/project-intelligence/` (this folder) |

## Verified today

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS (exit 0) |
| ESLint | PASS (0 errors, 13 warnings) |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Full `npm audit` | 9 dev-only findings (4 high, 5 moderate) |
| LIVE flags | All 11 present and false |
| `APP_ENV` | `staging` |
| Admin KYC SQL (56.6 HTTP 500) | Fixed in code; matches migration 020 |

## Not verified today

- `npm test` (the 2,239-assertion suite) and `npm run build`: `tsx` isn't declared, and the shell here was a Linux VM using macOS-built `node_modules`.
- Live HTTP UAT.
- Neon / Upstash connectivity.

## The four things to know before touching anything

1. **CI has never run because `ci.yml` is invalid YAML** (unquoted `Gate N:` step names). The cause is in the repo, not billing.
2. **The legacy SQLite prototype is still wired in.** It has unauthenticated wallet, deposit and fund routes plus `P2PContext.tsx`. It's not connected to the real ledger, but it contradicts the platform's controls. Decommission it.
3. **Lender commitment is unreachable through the app.** Nothing creates `compliance_cases` (the only path to lender `KYC_VERIFIED`) or writes `identity_records` (the DOB source for the age rule). This needs an owner decision on the authoritative DOB source, then a small build.
4. **Regulatory evidence:** all 21 categories are `PENDING_INSPECTION` and there are no documents in the repo. The policy is provisional. These are owner and legal deliverables.

## Guardrails (do not violate)

- Don't deploy, run `terraform apply` / `destroy`, enable LIVE flags, call real providers, or touch `crm-server` / `subnet-crm-server`.
- Don't commit `.env.local`, delete `lendenclub_p2p.db` (tracked, currently modified), or remove reports or zips.
- Never use `git reset --hard`, `git clean`, or force push. Stage files individually.

## Recommended next step

Phase 57.1 + 57.2:

- Fix the CI YAML and add `tsx`.
- Hard-disable the legacy routes.

Both are low risk and isolated. They let you get the first real CI run. Then do 57.4 (lender KYC completion) once the DOB-source decision is made. See `CURRENT_BLOCKERS_AND_NEXT_STEPS.md`.
