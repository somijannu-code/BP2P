# Phase History and Decisions

Source: git history (142 commits, 2026-11-16 → 2026-12-05), phase report titles and the Phase 56.x reports. Report claims are labelled "reported". Items re-verified in this pass are labelled "verified".

## 1. Origin

- **2026-11-16, baseline commit.** The project started from a SQLite / React prototype styled after a LenDenClub retail app (`lendenclub_p2p.db`, `src/lib/db.ts`, wallet and FMPP screens). The `package.json` name and description still say "LenDenClub-Equivalent Retail P2P Platform on Apache Fineract".
- **Phases 1–2.** Phase 1 was a technical audit. Phase 2 produced 34 product, regulatory and architecture specification documents. Phase 2 also decided to replace SQLite with PostgreSQL as the authoritative ledger (`AGENTS.md` rule 10).

## 2. Chronology

| Dates | Phases | What was built / decided |
|---|---|---|
| 11-16 | 3 | PostgreSQL schema, double-entry ledger (BIGINT paise), P2P subledger (largest-remainder allocation), Fineract client, test suite |
| 11-16 | 4 | Origination, underwriting, **manual marketplace (Model A)** |
| 11-16 | 5 | Integrations (escrow, eSign, collections), all sandbox; frontend redesign |
| 11-16 | 6 / 6.1 | Servicing: waterfall allocation, delinquency, collections, settlement, 5-way reconciliation; independent verification |
| 11-16 | 7 → 7.2.4 | Onboarding, KYC/AML, consent, maker-checker; repeated regulatory-accuracy corrections (DPDP, CICRA, Income-Tax, RBI references) |
| 11-16/17 | 8 → 8.2 | End-to-end integration; RBI 2025 paragraph mapping; design system / light theme |
| 11-17 | 9 / 9.1 | Pre-production security hardening and governance |
| 11-17 | 10 / 10.1 | Controlled staging deployment, UAT, release blockers |
| 11-17 | 11 → 11.1.2 | Retail marketplace product; exposure caps; consent and identity concurrency hardening |
| 11-17/18 | 12 → 12.1.1 | Stabilisation, analytics, grievance portal; signed server-derived authentication |
| 11-18 | 13 → 13.2 | Staging authentication with MFA/CSRF; standalone PG16; encrypted DR; OIDC; Fineract 10-step client; notification webhooks |
| 11-19/20 | 14 / 15 → 15.2.3 | Security blocker remediation; settlement dual-control; PostgreSQL concurrency; bigint lender distribution; audit immutability |
| 11-20 | 16 / 16.1 | **Rebrand to Bankscart**; environment foundation; cookie scoping |
| 11-20 | 17 / 17.1 | Identity, role selection, onboarding state machine (`onboarding_progress`) |
| 11-20 | 18 → 18.2 | KYC / PAN / bank / CKYC foundation (`verification_cases` + `verification_review_events`) |
| 11-20/21 | 19 → 19.2.2 | Underwriting rule engine; statutory cap fail-safe; RBI citation corrections |
| 11-21/23 | 20 → 20.1.1 | Borrower loan-request lifecycle; aggregate-exposure race fix |
| 11-23 | 21 / 21.1 | Listing and discovery. **Decision:** discovery is read-only and commitment controls were removed from discovery |
| 11-23 | 22 → 22.1.1 | **Model A commitment workflow** (`lender_commitments`); CA net-worth certification audit |
| 11-23/24 | 23 → 23.1.2 | Commitment aggregation and loan-formation readiness; regulatory evidence classification |
| 11-24 | 24 / 24.1 | Participant due diligence and eligibility policy engine; audit immutability; policy provenance; KYC-simulation hardening (simulated KYC prohibited in production) |
| 11-24 | 25 / 25.1 | Loan agreements, acceptance, pre-disbursement readiness; IDOR fix in agreement rejection |
| 11-24/25 | 26 → 26.1.4 | Repayment schedules, servicing, delinquency, chronology reconciliation, CIC calendar, evidence authenticity (many closure iterations) |
| 11-25/26 | 19 / 20 / 21 (portal) | Borrower portal, lender portal, admin / operations / compliance portal |
| 12-03 | 24-privacy, 25-evidence, 26–37 | DPDP data-subject rights and PMLA retention; durable encrypted evidence storage; HSTS / HTTPS cutover prep; Redis hardening; **APP_ENV production-infra mode separated from sandbox financial gates (Phase 33)**; owner-input preflight |
| 12-04 | 38–45 | Neon credential rotation / recovery incidents; Upstash; migration audit; PAN blind-index collision fix (44); final readiness and UAT (45) → NO-GO |
| 12-04 | 46–54 | Next.js upgraded to 16.5.0 (0 production vulnerabilities); webpack build; OCI SSH / serial-console recovery saga; staging deployment helper hardening |
| 12-04/05 | 55, 56, 56.1–56.3 | Go/no-go assessment; DR orchestrator, secret redactor, SLO monitor, 21-category evidence registry, OCI production IaC (not applied) |
| 12-05 | 56.4 | Environment discovery; local PG16 DR test; Terraform validate; OCI WORM bucket schema fix |
| 12-05 | 56.5 | Neon PG18.7 and Upstash TLS verification; authenticated UAT; push rejected (PAT lacked `workflow` scope) |
| 12-05 | 56.6 | Neon cloud backup and isolated restore; pool safety; marketplace `risk_category` normalisation fix (`280c6f1`); full lifecycle UAT up to listing; admin KYC 500; Actions run failed with 0 jobs |
| 12-05 | **56.7 (latest)** | Admin KYC SQL repaired (`4a7522d`); `workflow_dispatch` added to `ci.yml`; `npm audit fix` (dev: 15 → 9, 0 critical); commitment gate confirmed fail-closed; Actions failure attributed to GitHub billing |

Phases 27–56 were mostly infrastructure, operations and documentation. Functional feature development effectively stopped after the Phase 21 admin portal (2026-11-26), apart from the privacy, evidence-storage and bug-fix work on 12-03 / 12-05.

## 3. Key decisions (preserve unless the owner authorises a change)

1. **Model A only.** No FMPP, auto-invest, pools or automatic allocation. Enforced by 403 stubs plus explicit per-listing commitment.
2. **PostgreSQL is authoritative**; money is stored as integer paise. Ledger entries are immutable; corrections use compensating entries.
3. **Sandbox only.** `FINANCIAL_ENVIRONMENT=sandbox`; 11 `LIVE_*_ENABLED=false`:
   - ESCROW, DISBURSEMENT, COLLECTIONS, ESIGN, FINERACT_POSTING
   - AADHAAR_KYC, PAN_VERIFICATION, BUREAU_PULL, SANCTIONS_SCREENING, CKYCR, REGULATORY_REPORTING
4. **APP_ENV ≠ financial environment (Phase 33).** Production infrastructure mode doesn't unlock financial execution.
5. **Simulated KYC and provisional policy are prohibited in production.** `BANKSCART_POLICY_2025_V1` is PROVISIONAL and not board-approved or production-authorised.
6. **Dual escrow through an independent trustee**; no customer-held wallets.
7. **Fail-closed regulatory evidence registry.** A category can't be marked VERIFIED without reviewer identity, a SHA-256 hash and an inspection timestamp.
8. **CRM isolation.** `crm-server` and `subnet-crm-server` must not be touched (stated in the OCI Terraform header).

## 4. Reported vs. verified conflicts found in this pass

| Topic | Report says | This pass found |
|---|---|---|
| GitHub Actions failure | 56.6/56.7: external billing / runner dispatch block | `ci.yml` fails YAML parsing at line 30 (`- name: Gate 1: …`, an unquoted second colon). GitHub fails an unparseable workflow instantly with 0 jobs, which also explains the HTTP 422 "no workflow_dispatch trigger". The cause is in the repo, not the account (billing not separately disproven) |
| Commitment blocker | 56.7: needs authorised maker-checker approval on `customer_onboarding_applications` plus DOB in `identity_records` | No application code creates `compliance_cases` rows or writes `identity_records`. The approval path the report assumes is unreachable without direct DB seeding, so it's a functional gap |
| `npm test` reproducibility | PASS 2,239/2,239 | Not re-run: `tsx` isn't a declared devDependency. Legacy `test:phase3/5` scripts fail to compile (TS5095) |
| Model A enforcement | PASS | True for the v1 API. However, legacy `/api/marketplace/fund`, `/api/escrow/*` and `/api/simulate/monthly-cycle` remain live, unauthenticated, wallet-based and wired into `P2PContext.tsx`; `FmppView.tsx` still exists |
| README | "Current Phase: Phase 3" | Stale by 53 phases |
