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

1. **Migration 040 is not applied to the Neon sandbox.** Until it is, the lender and borrower onboarding APIs on localhost (which use Neon) will fail when writing the new identity columns. Applying it is a database write and needs owner approval.
2. **Two parallel PAN checks exist.** `VerificationService` (`/onboarding/verification/pan`, writes `verification_cases`, read by eligibility) and the new identity service. In unit isolation, eligibility still reports "PAN verification MISSING" and "penny-drop missing" because those come from the separate verification routes, which the live UAT performs. Next step (58.6): make the identity decision also produce the PAN verification case, or have eligibility accept the verified identity record, and add the DigiLocker consent + selfie UI.
3. Live providers (DigiLocker requester / KYC aggregator, PAN verification, CKYC, face match) need owner contracts and legal approval before any live flag is enabled.
