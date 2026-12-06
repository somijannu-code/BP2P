# Phase 65A — Provider-Call Layer and Deepvue Pilot Adapter

**Date:** 2026-12-06 · **Branch:** `phase-57/integrity-closure` · **Environment:** sandbox; all 11 `LIVE_*_ENABLED=false`
**Decision (owner, 2026-12-06):** Deepvue is the temporary KYC provider for testing; Digio is the preferred final provider subject to quote. The adapter is isolated so Digio can replace it without touching onboarding logic.

## 1. Provider evaluation (summary)
Deepvue covers DigiLocker e-Aadhaar, face match, liveness, bank penny drop and name match. Its public docs show **no sandbox** (production base URL only — every call is live and billed), **no published PAN response schema**, and no CKYC, e-sign or eNACH. Digio publishes a sandbox and covers KYC incl. CKYC, DigiLocker, AML, Aadhaar eSign and eNACH. Escrow (bank/trustee) and credit bureau membership are separate regulated relationships for the owner.

## 2. Delivered

| Component | Detail |
|---|---|
| `src/lib/providers/provider-http.ts` | Vendor-neutral call layer: hard timeout; retries **only** for idempotent calls on 429/500/502/503/504/network (exponential backoff + jitter); per-provider/operation circuit breaker (5 failures → 60 s open); errors never echo URLs, query strings, headers or secrets |
| Migration **043** `provider_call_log` | One row per call: provider, operation, outcome, HTTP status, provider sub-code, provider transaction id, attempts, latency, participant id, mode. **No bodies, no URLs, no PAN/Aadhaar/account numbers** |
| `src/lib/kyc/providers/deepvue/deepvue-client.ts` | Built only from documented contracts (fetched 2026-12-06): authorize (24 h token cache), DigiLocker initiate-session / access-token / e-Aadhaar, face match, liveness, penny drop, name match. Reads documented fields only; DigiLocker authorization URL must be `https://*.deepvue.tech` (no open redirect); consent required before identity calls; billed/side-effect calls (penny drop, DigiLocker, face) never retried; returns Aadhaar **last 4 only**; never asserts UIDAI signature validation (Deepvue does not report it → Phase 58 rules route such cases to officer review) |
| PAN via Deepvue | **Deliberately not mapped** (`PROVIDER_MAPPING_UNCONFIRMED`) until a redacted live sample confirms the schema |
| `src/lib/kyc/providers/provider-pilot.ts` | Real provider allowed only when: `KYC_PROVIDER=deepvue`, `APP_ENV` development/staging, `FINANCIAL_ENVIRONMENT=sandbox`, `PROVIDER_PILOT_ACK=internal-testers-only`, credentials set, and the participant's email domain is in `PROVIDER_PILOT_EMAIL_DOMAINS`. Everyone else → sandbox provider. Production never uses the pilot path |
| `scripts/ops/deepvue-smoke.ts` (owner-run) | Authorize + name match on synthetic names; `--pan` checks the tester's own PAN (typed at a prompt) and prints only the response **shape** (status values shown, personal values masked) |
| Hygiene | Deepvue credentials added to the secret redactor; `.env.example` documents the pilot settings (empty by default) |

## 3. Verification

| Check | Result |
|---|---|
| Phase 65 suite (simulated transport using documented responses — no live calls, no cost) | 25/25 PASS |
| Full regression (108 suites) | **2,739 passed, 0 failed** |
| `tsc --noEmit` / ESLint | PASS / 0 errors |
| `next build` | PASS, 85/85 |
| Live Deepvue call | **NOT_TESTED** — this machine's network cannot reach Deepvue; owner runs the smoke script on the Mac |
| DigiLocker redirect parameter name (`digilocker_code` vs `code`) | **UNCONFIRMED** in Deepvue docs — to be observed in the first owner pilot run |

Defect caught during the phase: importing the smoke script into a test loaded `.env.local` (real credentials, Neon URL) into the test process. Fixed by moving the masking function to `src/lib/providers/response-shape.ts`; the script loads `.env.local` only when executed.

## 4. Owner actions
1. Add to `.env.local` (never commit): `DEEPVUE_CLIENT_ID`, `DEEPVUE_CLIENT_SECRET`.
2. `npx tsx scripts/ops/deepvue-smoke.ts` → expect `authorize: OK` and a name-match score.
3. `npx tsx scripts/ops/deepvue-smoke.ts --pan` with **your own** PAN → share `docs/implementation/phase-65/deepvue-smoke-shape.json` (shape only) so PAN can be mapped.
4. Apply migrations 041–043 with backup (`--expect=041,042,043`).
5. Do not run the pilot for real customers: internal testers only until RBI registration, the provider contract and a DPDP data-processing agreement are in place.

## 5. Next (65B/65C)
- 65B: DigiLocker redirect + callback routes, selfie capture upload (liveness + face match against the Aadhaar photo), wired into onboarding through the pilot guard; Phase 58 identity decision unchanged.
- 65C: sandbox disbursement (maker → checker → simulated escrow transfer with per-lender debits) with the repayment schedule anchored to the disbursement value date.
