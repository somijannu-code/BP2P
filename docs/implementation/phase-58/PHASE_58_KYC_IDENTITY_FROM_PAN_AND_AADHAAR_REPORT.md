# Phase 58: KYC Identity from PAN + Aadhaar (ADR-001)

**Date:** 2026-12-05 (IST)  **Branch:** `phase-57/integrity-closure` (continued)  **Design:** `docs/project-intelligence/ADR_001_KYC_IDENTITY_FROM_PAN_AND_AADHAAR.md`
**Scope:** sandbox only. `LIVE_AADHAAR_KYC_ENABLED`, `LIVE_PAN_VERIFICATION_ENABLED` and `LIVE_CKYCR_ENABLED` remain `false`. No Neon writes. No push.

## What changed

| Area | Change |
|---|---|
| Identity provider contract (new) | `src/lib/kyc/identity/types.ts`: `verifyPanDetailed` (issuer status, holder type, name, DOB, PAN–Aadhaar link), `fetchAadhaarEDocument` (DigiLocker, consent-gated, signature validity, last-4 only), `matchFace` (live photo + liveness) |
| Sandbox provider (new) | `sandbox-identity-provider.ts`: deterministic synthetic identities keyed by PAN; never echoes typed input; 9 scenario PANs `SBXPZ0001Z`–`SBXPZ0009Z` (DOB mismatch, name mismatch, minor, PAN inoperative, not Aadhaar-linked, face mismatch, invalid signature, provider outage, PAN not found) |
| Provider registry (new) | `provider-registry.ts`: sandbox → synthetic; production → requires the live PAN + Aadhaar gates **and** a licensed adapter (none wired), so it fails closed |
| Decision service (new) | `identity-verification-service.ts`: 10 checks (PAN found, individual holder, operative, Aadhaar-linked, e-document signature, name match ≥ 80, DOB match, age ≥ 18 from verified DOB, face match ≥ 80 + liveness, PAN not registered to another participant) → `AUTO_VERIFIED` or `EXCEPTION`. Writes `identity_records` (PAN AES-256-GCM + blind index, Aadhaar masked), an append-only decision record and, on exception, an idempotent `KYC_REVIEW` case, all in one transaction |
| Name / age rules (new) | `name-match.ts`: honorific / initial / order-tolerant name score; age in completed years on the IST calendar date |
| Migration 040 (new) | Aadhaar columns nullable (Aadhaar is voluntary); verified-identity columns; one identity record per participant; `identity_verification_decisions` (UPDATE / DELETE / TRUNCATE blocked); `compliance_cases.case_details`; at most one open case per participant and case type |
| Maker-checker | `openOrReuseCase`; KYC becomes verified only when **no** other case for the participant is open; checker rejection now sets `KYC_REJECTED` with the recorded reason |
| Onboarding | `kyc-finalization.ts`: one rule for borrowers and lenders. Straight-through `KYC_VERIFIED` + participant `ACTIVE` only if identity is `AUTO_VERIFIED` and sanctions / PEP are clear (and no EDD for borrowers); otherwise the matching case(s) open and the application goes to review. AML screening now runs on the **verified** legal name. Lender and borrower APIs accept `aadhaarConsent` and `livePhotoCaptureRef` |

## Root cause of the Phase 56.7 commitment blocker, confirmed

1. Lender onboarding decided on the typed name only, never wrote `identity_records` (the eligibility DOB source), and opened no case when screening raised an alert.
2. Sanctions screening correctly fails closed when the watch-list sources are missing or stale (`SOURCE_UNAVAILABLE` / `SOURCE_STALE`). That is the likely cause of `KYC_REVIEW_REQUIRED` in the live Neon UAT, but with no case created an officer could never clear it.

Both are now addressed: the verified DOB is persisted, and every review reason opens an officer-actionable case.

## Tests

`tests/phase-58/identity-verification.test.ts`: 60 assertions. They cover:
- name and age rules;
- sandbox determinism and no-echo behaviour;
- happy path with encrypted PAN and masked Aadhaar;
- privacy scan of persisted text fields;
- all 9 exception scenarios;
- Aadhaar consent declined (alternate route, no Aadhaar data stored);
- missing live photo;
- duplicate PAN;
- idempotent case;
- immutable decision log;
- malformed PAN;
- production gate;
- lender STP to `KYC_VERIFIED` + `ACTIVE`, with `RULE-LND-AGE` and the KYC-status blocker cleared;
- maker-checker approval, self-approval block, two-case rule, and reasoned rejection.

Updated existing tests (behaviour change, not weakening):
- Migration inventory assertions 39 → 40 (`database/schema.test.ts`, `phase-26` AUDIT-07, `phase56` P56-DR-01).
- `phase7` end-to-end onboarding now uses individual-format PANs (4th character `P`) plus Aadhaar consent and a live photo. The old `ABCDE…` PANs denote non-individual holders and now correctly route to review.

| Check (Linux VM, no `DATABASE_URL`) | Time (UTC) | Exit | Result |
|---|---|---|---|
| `tsx tests/run-all-tests.ts` (×3, consecutive) | 10:30–10:33 | 0 | **2,456 passed / 0 failed** each run |
| `tsc --noEmit` | 10:29 | 0 | PASS |
| `npm run lint` | 10:29 | 0 | 0 errors, 13 warnings (unchanged) |
| `lendenclub_p2p.db` SHA-256 | 10:29 | — | unchanged (`bbf34ee2…`) |

## Open items

1. ~~Migration 040 is not applied to the Neon sandbox.~~ **Done 2026-12-05 (owner-approved, owner-run)**. See the section below.
2. **Two parallel PAN checks exist.** `VerificationService` (`/onboarding/verification/pan`, writes `verification_cases`, read by eligibility) and the new identity service. In unit isolation, eligibility still reports "PAN verification MISSING" and "penny-drop missing" because those come from the separate verification routes, which the live UAT performs. Next step (58.6): make the identity decision also produce the PAN verification case, or have eligibility accept the verified identity record, and add the DigiLocker consent + selfie UI.
3. Live providers (DigiLocker requester / KYC aggregator, PAN verification, CKYC, face match) need owner contracts and legal approval before any live flag is enabled.

## Neon sandbox migration 040 (owner-approved, executed on the owner's Mac)

Command: `npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=040`. Evidence: `neon-migration-040-evidence.json` (no credentials; scanned).

| Step | Result |
|---|---|
| Environment gates | PASS: `FINANCIAL_ENVIRONMENT=sandbox`, 11/11 `LIVE_*_ENABLED=false`, `APP_ENV=staging` |
| Target | Neon direct (unpooled) endpoint, database `neondb`, PostgreSQL 18.7 (`180007`) |
| Pre-state | 39 migrations applied, only `040` pending; 1 participant / 1 auth user present (not created by this phase) |
| Backup (before any change) | PASS: `pg_dump -Fc` 713,194 B, 1,350 TOC entries, 61.7 s; AES-256-GCM → `.staging-backups/neon/neondb-pre-040-2026-12-05T10-39-37-987Z.dump.enc` (ciphertext SHA-256 `8a90d025…9029`, plaintext SHA-256 `377ea65d…8a22`); decrypt round-trip verified; key stored outside the repo in `~/.bankscart-backup-keys/` |
| Apply | PASS: `040_identity_verification_and_kyc_cases.sql` via `MigrationRunner` (single transaction) |
| Post-verify | PASS: 40 migrations (latest `040`), `identity_verification_decisions` present, 2 new unique indexes, 2 immutability triggers, `identity_records.aadhaar_masked` nullable |
| App readiness (`GET localhost:3000/api/ready`, 10:40 UTC) | `READY`; migrations "40/40 forward-only migrations applied"; database and Redis `UP`; financial execution gates `LOCKED` |

Rollback: the migration is additive. If ever needed, restore the encrypted pre-040 backup into a **new** Neon branch, verify, then repoint `DATABASE_URL` (owner-approved).
Note: the OCI staging server (if running older code) is unaffected. `MigrationRunner` ignores applied versions it has no file for, and old code never writes the new columns.

---

## 58.6: KYC UI, PAN-check consolidation, DPDP consent gate

Skills applied (installed in `.claude/skills/`): senior-frontend, frontend-design, ui-ux-pro-max (UI), senior-backend (API / DB), code-reviewer and vulnerability-scanner (self-review of the diff).

| Area | Change |
|---|---|
| PAN consolidation | The identity decision now writes the participant's `verification_cases` PAN record (VERIFIED or FAILED from the issuer result; latest result wins, fail-closed; sandbox-labelled; masked PAN only). Eligibility and the admin KYC queue therefore see one PAN truth. A verified lender no longer shows "PAN verification MISSING" |
| New UI: `IdentityVerificationStep` | DigiLocker consent (unticked by default; Aadhaar voluntary, with an alternative-route explanation) plus live photo from the camera on explicit action. Handles camera denied / unavailable. Photo stays on the device in sandbox (only a one-time reference is sent) |
| New UI: `KycOutcomePanel` | Shows the true status (verified / under review / rejected) with plain-language identity reasons. Sanctions / PEP / EDD are never disclosed to the customer (PMLA tipping-off): they appear only as "a standard compliance check" |
| Lender and borrower wizards | New "Verify identity" step; no hard-coded `participantId` (was 201 / 101; the server derives it from the session); no pre-filled fake person / PAN; PAN and IFSC format checks before Next; itemised DPDP consents, none pre-ticked; submit disabled until all are given; truthful result screen; "wallet" wording removed |
| Fabricated result removed | Borrower wizard `?step=5` used to display a made-up "VERIFIED" result (fake application ID, scores, sanctions "CLEAR"). Removed |
| Server consent gate | `/api/v1/onboarding/lender` and `/borrower` return 400 `CONSENT_REQUIRED` unless `consentsAccepted === true` (checked after authentication, before any work). Previously the services recorded consents regardless of what the user ticked |
| Routes | New `/lender/onboarding` and `/borrower/onboarding` inside the portal shells (session-guarded). Fixes a regression from 57.3 (the wizards were only reachable through `/`), and the lender KYC page's broken `/onboarding` link (404) |

### Self-review findings fixed before commit (code-reviewer / vulnerability-scanner)
1. **High, confirmed:** `Permissions-Policy: camera=()` on every page blocked the camera, so the live-photo step could never work. The camera is now allowed for this origin only on the two onboarding pages; every other page stays `camera=()`. Regression-tested.
2. **Medium, plausible:** the stream was attached in `requestAnimationFrame` before the `<video>` element was guaranteed to render (black preview, "Take photo" a no-op). It is now attached in an effect after render.
3. **Medium:** the borrower wizard allowed Next with empty or invalid fields. Validation added.

### Tests
`tests/phase-58/kyc-ui-and-pan-consolidation.test.ts`: 45 assertions. They cover:
- tipping-off text;
- wizard source invariants (no hard-coded participant, no pre-filled PAN, no pre-ticked consent, no fabricated result, no screening details shown, truthful outcome);
- **real route handlers** returning 400 without consent and 401/403 without a session;
- routes and links;
- camera policy scoping;
- PAN case VERIFIED / FAILED / downgrade / no-login-account cases;
- eligibility PAN blocker cleared.

Updated: `tests/phase-15/security-blocker-remediation.test.ts`. The four legitimate-user onboarding requests now send `consentsAccepted: true`; the security assertions are unchanged.

| Check | Result |
|---|---|
| Full regression (no `DATABASE_URL`) | **2,501 passed / 0 failed** |
| `tsc --noEmit` | PASS |
| `npm run lint` | 0 errors, 12 warnings (was 13) |
| Browser (owner's dev server) | Signed-out `/lender/onboarding` → `/login?next=%2Flender%2Fonboarding` (PASS) |
| Browser: wizard screens at 375 px / 1280 px, camera flow, error states | **NOT_TESTED.** It needs a signed-in sandbox account, which would be a Neon write (pending owner approval with Phase 59) |

### Remaining
- Lender bank penny-drop from `LenderOnboardingService` is still not persisted to `bank_accounts`. The real UI flow covers it through `/onboarding/verification/bank`; consolidate it the same way as PAN.
- Live face-match: a real provider will need the image itself (uploaded over TLS to the contracted provider); in sandbox it is never sent.
