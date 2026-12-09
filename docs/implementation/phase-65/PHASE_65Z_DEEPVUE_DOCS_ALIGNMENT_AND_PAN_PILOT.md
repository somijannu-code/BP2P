# Phase 65Z — Deepvue adapter re-checked against docs.deepvue.ai; PAN wired for pilot testers

Source: https://docs.deepvue.ai (reference overview, llms.txt index, authentication, errors, rate limits,
quickstart, DigiLocker, e-Aadhaar, face match, liveness, penny drop, name match), read 9 Dec 2026.

## Contract check — adapter vs published docs
| API | Docs | Adapter | Result |
|---|---|---|---|
| Authorize | `POST /v1/authorize`, form `client_id`, `client_secret` → `access_token`, `token_type`, `expiry` (24 h) | same; cache to `min(expiry, 24 h) − 5 min` | Match |
| PAN Basic | `GET /v1/verification/panbasic?pan_number=`; Bearer + `x-api-key` → `data.pan, full_name, status, category, name_information.pan_name_cleaned` | **new** `verifyPan` | Implemented |
| DigiLocker initiate | `POST /v1/kyc/digilocker/initiate-session`; `x-api-key`+`client-id`; `consent, purpose, redirect_url, doc_types` → `transaction_id, data.authorization_url` | same | Match |
| DigiLocker access token | `consent, purpose, initial_deepvue_transaction_id, digilocker_code` | same | Match |
| e-Aadhaar | `POST /v1/kyc/digilocker/eaadhaar` → `masked_uid, proof_of_identity, proof_of_address, photo` | same | Match |
| Face match | `POST /v1/facematch` multipart `file_a, file_b` → `data.match, confidence`; 415 `NO_FACE_FOUND` | same | Match |
| Liveness | `POST /v1/liveness-check` `{image}` → `data.is_live, score`; 200 `FACE_NOT_DETECTED` | same | Match |
| Penny drop | `GET /v1/verification/bankaccount` → `account_exists, name_at_bank, utr, amount_deposited` | same; never retried | Match |
| Name match | `GET /v1/name-match` → `data.score` | same | Match |
| Errors | 429 / 500 / 503 retry with backoff; `INSUFFICIENT_BALANCE` (400) do not retry | 429/5xx/`SOURCE_FAILURE` retried only on read-only lookups; 400 not retried | Match |
| Rate limits | per API key; Starter 1/s, 30/min, 1,000/day; backoff from 1 s | **Deepvue backoff base now 1 s** (was 0.4 s) | Fixed |

## Changes
- `provider-http.ts`: `backoffBaseMs` option.
- `deepvue-client.ts`: all calls use 1 s backoff base; `verifyPan` implemented (returns last-4, VALID flag, holder type, name on PAN, transaction id — never the full PAN). A response for a different PAN is rejected.
- `deepvue-identity-provider.ts` (new): pilot identity provider. PAN via Deepvue; Aadhaar e-document and face match report UNAVAILABLE (DigiLocker redirect and selfie screens are not built), so pilot customers go to manual review, never auto-verified.
- `provider-registry.ts`: `getIdentityProvider({ participantId, participantEmail })` returns the Deepvue provider **only** when `evaluateKycProviderPilot` allows (KYC_PROVIDER=deepvue, staging/development, sandbox financial environment, `PROVIDER_PILOT_ACK=internal-testers-only`, credentials, tester email domain). Production still fails closed.
- `identity-verification-service.ts`: looks up the login email (only when `KYC_PROVIDER` is set) to decide pilot eligibility.
- `scripts/ops/deepvue-smoke.ts --pan`: now one call to the documented PAN Basic via the app's own mapping (was an undocumented PAN Plus V2 probe); prints no personal values.

## Known limits (not in public docs — ask Deepvue)
1. PAN Basic has **no date of birth and no PAN–Aadhaar link status** → `PAN_AADHAAR_LINKED` stays unconfirmed. Need a documented PAN-Aadhaar link / PAN-with-DOB API.
2. DigiLocker callback: query parameters appended to `redirect_url` (where `digilocker_code` comes from) are not documented.
3. Idempotency-key header, webhook HMAC scheme, rate-limit response headers.
4. Only status `VALID` is documented for PAN Basic; anything else is treated as not confirmed operative.

## Verification (local, 9 Dec 2026)
New suite Phase 65Z 13/13; full regression 131 suites, 3,459 assertions, 0 failed; tsc clean; ESLint 0; build 88/88.
No live Deepvue call made; pilot remains off in `.env.local`. Not pushed; GitHub CI not run.

## Addendum — PAN Plus from the Deepvue dashboard API reference (9 Dec 2026, shared by the owner)
The dashboard reference lists APIs not in the public docs index:

| API | Price (ex-GST) | Decision |
|---|---|---|
| `GET /v2/verification/pan-plus` → `pan_number, full_name, dob, gender, category, aadhaar_linked, masked_aadhaar, email, phone_number, address` | ₹3.50 | **Adopted** for the pilot identity provider: closes the DOB and PAN–Aadhaar-link gaps in one call. Email, phone and address are never read (data minimisation). |
| `GET /v1/verification/pan-aadhaar-link-status?pan_number&aadhaar_number` | ₹2.00 | **Not used**: needs the full 12-digit Aadhaar number, which the platform never collects (ADR-001 privacy invariant); PAN Plus already returns `aadhaar_linked`. |
| `GET /v1/verification/pan-to-fathername` (dashboard title mislabelled "Digilocker E-Aadhaar") | ₹2.00 | **Not used now**. Candidate for CKYC upload (father/spouse name) later. |

Mapping rules: `category` person/individual → INDIVIDUAL; `sub_code` SUCCESS required (else NOT_FOUND);
PAN status ACTIVE only when `aadhaar_linked` is true, INOPERATIVE when false (CBDT: unlinked individual PAN is inoperative),
unknown when absent. Every field is optional because the schema is "inferred from observed responses".
Aadhaar e-document and face match remain UNAVAILABLE in the pilot provider → manual review, never auto-verify.

Verification: Phase 65Z 16/16; full regression 131 suites, 3,462 assertions, 0 failed; tsc clean; ESLint 0; build 88/88.
