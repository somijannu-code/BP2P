# Phase 65Y — Deepvue integration aligned to Deepvue's confirmed facts (9 Dec 2026)

## Facts confirmed by Deepvue (vendor email, relayed by the platform owner)
- No separate sandbox host. One set of credentials and `https://production.deepvue.tech` serve trial/UAT and production.
- The trial is real production with limited credits; there is no mock data.
- Access token valid 24 h; generating a token is free.
- Billing is success-only (HTTP 200). A 200 that failed at source is eligible for credit-back.
- `SOURCE_FAILURE` = upstream source temporarily unreachable: retry with backoff; if persistent, escalate with the `transaction_id`.
- Retries should carry an idempotency key to avoid double billing (header name not yet provided).
- Webhook payloads carry an HMAC signature (scheme not yet provided).

## Changes
| Area | Change |
|---|---|
| `provider-http.ts` | New opt-in `retryUnbilledFailures`: a call that received a definite failure (429/5xx or `SOURCE_FAILURE` sub-code) is retried with the existing exponential backoff + jitter (max 3 attempts). Timeouts and network errors are **never** retried for such calls, because the provider may have completed and billed them. |
| `deepvue-client.ts` | Enabled for read-only lookups only: DigiLocker e-Aadhaar fetch, face match, liveness. Not enabled for session start, one-time DigiLocker code exchange, or penny drop (money-moving). Header notes record the no-sandbox / billed-live facts. Token cache already 24 h minus a 5-minute margin. |
| `provider_call_log` | Already stores Deepvue `transaction_id` and `sub_code` (no URL, query, body or PII) — used for escalation. |
| `.env.local` (not committed) | Deepvue credentials set; obsolete `DEEPVUE_SANDBOX_*` keys removed; `KYC_PROVIDER` and `PROVIDER_PILOT_ACK` left empty, so the pilot guard keeps every live call off. |

## Safety position
Because there is no sandbox, every Deepvue call from the app is live and billed. The pilot guard
(`evaluateKycProviderPilot`: internal testers only, sandbox financial environment, explicit `PROVIDER_PILOT_ACK`) is the
only barrier and stays off. No live call was made in this phase.

## Still pending from Deepvue
Idempotency-key header name · exact JSON request/response payloads (PAN and DigiLocker redirect mapping stay
`PROVIDER_MAPPING_UNCONFIRMED`) · rate limits · compliance pack · root cause of the two 7-Dec incidents · webhook HMAC scheme.

## Verification (local, 9 Dec 2026)
- New suite `Phase 65Y Billing-aware provider retries`: 6/6.
- Full regression (sharded): 130 suites, 3,446 assertions, 0 failed.
- `tsc --noEmit` clean; ESLint 0 problems; `next build --webpack` 88/88 pages.
- Not pushed; GitHub CI not run.
