# Bankscart P2P: Delivery Roadmap to Go-Live

**Created:** 2026-12-05. **Baseline:** `8b98c9a` + regression suite executed 2026-12-05 → 2,239 passed / 0 failed.
**Rule:** every phase ends with tsc + lint + full regression green, a phase report in `docs/implementation/phase-<n>/`, and a commit on its own branch. Pushing, Neon writes and anything production need owner approval.

There are three tracks. Only Track 1 is engineering. Go-live needs all three.

---

## Track 1: Engineering completion (Claude, phase by phase)

| Phase | Goal | Exit criteria | Owner input needed |
|---|---|---|---|
| **57: Integrity closure** | Make CI real, remove the unsafe legacy prototype surface | `ci.yml` parses; `tsx` declared; 7 legacy mutating routes + `/api/state` + `/api/pin` return 410; new tests green; first GitHub Actions run with real jobs | Approval to push the branch |
| **58: KYC from PAN + Aadhaar (ADR-001)** | Verified identity (DigiLocker Aadhaar e-document / CKYC + PAN verification + face match) for borrowers and lenders; straight-through when clean, maker-checker for exceptions; makes Model A commitment reachable | `identity_records` written from verified sources; exceptions create compliance cases; maker≠checker → `KYC_VERIFIED`; single onboarding status; tests | Decided 2026-12-05 (ADR-001). **58.1–58.7 done 2026-12-05 (2,501/0); migration 040 applied to Neon sandbox (owner-run, backed up)**; UI browser walkthrough pending a sandbox test account; live providers need contracts |
| **59: Commitment → loan formation E2E (sandbox)** | Prove commitment, confirm, withdraw, funding threshold, loan formation readiness | **Done 2026-12-05 in-process (both KYC paths, 2,544/0)**; maker-checker bypass fixed; Neon run = owner command | Owner runs `npx tsx scripts/ops/sandbox-uat-phase59.ts` |
| **60: Agreements → pre-disbursement E2E (sandbox)** | Agreement publish / accept / reject; readiness gates | Sandbox UAT; eSign stays simulated | — |
| **61: Servicing E2E (sandbox)** | Schedules, simulated repayments, delinquency, reconciliation, closure | Sandbox UAT | — |
| **62: UI consolidation** | Remove `P2PContext` / `lib/db.ts` legacy UI dependencies; all portals on `/api/v1` | 89+ pages build; browser smoke tests; legacy SQLite layer deleted (DB file left on disk) | — |
| **63: Security hardening** | Nonce-based CSP; ESLint / eslint-config-next major upgrade (clears the dev vulnerabilities); authorization matrix test for all 158 routes; rate-limit review | 0 high dev vulnerabilities; route-auth matrix test | — |
| **64: Staging release** | Deploy to OCI staging from green CI; full UAT; DR drill | Staging UAT report | Approval for the staging deploy |

### Go-live phases (live APIs, sandbox removed)

| Phase | Goal | Exit criteria | Owner input needed |
|---|---|---|---|
| **65: Live provider integration** | Replace each sandbox adapter with the contracted live provider, tested in the provider's UAT environment: PAN, DigiLocker / KYC aggregator, CKYC, face match, AML screening, credit bureaus, eSign, eNACH, trustee escrow bank, payment, SMS / email | Each adapter passes contract tests in provider UAT; LIVE flags still **off** | Signed contracts + UAT credentials per provider |
| **66: Production readiness** | Production infrastructure (owner-authorised `terraform apply`), production database + DR drill, independent penetration test and IS audit, Board-approved policy loaded, RBI registration and NOF recorded in the evidence registry | All 21 evidence categories VERIFIED; pen-test findings closed; go / no-go sign-off | Track 2 complete; management authorisation |
| **67: Controlled pilot (FIRST LIVE)** | `FINANCIAL_ENVIRONMENT=production`; LIVE flags switched on one at a time with written approval; limited invited lenders / borrowers, low caps; daily reconciliation | Clean reconciliation for the pilot period; no Sev-1 incidents | Per-flag written approval |
| **68: Public launch** | Open registration; caps to policy limits; monitoring and on-call | Pilot review signed off | Management go-live decision |

The code already enforces this order: live operations stay blocked until the RBI registration and NOF records are present and maker-checker approved, whatever the environment variables say.

## Track 2: Regulatory and business prerequisites (owner / legal / compliance)

These can't be built in code. Each one, once supplied, is recorded in the evidence registry by a named reviewer with a SHA-256 hash.

1. RBI NBFC-P2P Certificate of Registration; CA certificate for NOF ≥ ₹2 crore
2. Escrow trustee and escrow bank agreements (dual escrow)
3. Board approvals: commencement, Model A matching policy, KYC/AML policy, `BANKSCART_POLICY_2025_V1` (to move from PROVISIONAL to approved and production-authorised)
4. CIC memberships and reporting arrangements
5. Provider contracts: PAN, CKYC, bank verification, Aadhaar / OKYC (if used), AML screening, eSign, eNACH, payment, SMS / email
6. Principal grievance officer; DPDP compliance record; BCP / DR policy; independent IS audit; cybersecurity assessment; vendor / outsourcing register; Fineract accounting sign-off

## Track 3: Go-live switch-over (together, one gate at a time)

1. For each signed provider: Claude builds and tests the live adapter against the provider's UAT environment → owner approves enabling that single `LIVE_*_ENABLED` flag in production config.
2. Production infrastructure: owner-authorised `terraform apply` of `infrastructure/oci-prod` (never touching `crm-server` / `subnet-crm-server`).
3. Production database migration and backup / restore drill.
4. Controlled pilot (limited lenders / borrowers, low limits) → review → public launch.

**Current go-live verdict: NO-GO** until Tracks 2 and 3 are complete.

---

## Phase 57 detail (57.1–57.3 done 2026-12-05: 2,396/0 regression; see docs/implementation/phase-57/)

| Step | Change | Files | Tests |
|---|---|---|---|
| 57.1 | Quote CI step names; Node 22; production-only audit gate that fails on high/critical; declare `tsx`; repair the `test:phase*` script aliases | `.github/workflows/ci.yml`, `package.json`, `package-lock.json` | `tests/phase-57/ci-and-legacy-decommission.test.ts` (workflow syntax guard, script declarations) |
| 57.2 | Legacy SQLite routes → HTTP 410 `LEGACY_PROTOTYPE_ROUTE_DECOMMISSIONED`, audited; no `lib/db` import in them | `src/lib/legacy/decommissioned-route.ts` (new); `src/app/api/{escrow/deposit,escrow/withdraw,marketplace/fund,borrower/apply,kyc/verify,simulate/monthly-cycle,pin,state}/route.ts` | Same test file: every route returns 410 for GET/POST, no SQLite import, no wallet mutation |
| 57.3 | Session-aware home page: anonymous → public landing (sign-up / sign-in); signed-in → `/lender`, `/borrower`, `/admin`; retire the legacy dashboard (incl. unbacked "~12.8% IRR" figure) | `src/app/page.tsx`, `src/context/P2PContext.tsx`, `src/components/lender/LenderDashboard.tsx` | Browser smoke tests + regression |
| 57.4 | Phase report + regression | `docs/implementation/phase-57/` | Full suite |

Rollback: revert the phase-57 branch commit. No database, configuration or financial-control changes.
