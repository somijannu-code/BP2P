# Digio Adapter — Source Notes (UNVERIFIED)

**Status:** written from public material only, 2026-12-07. **Never called against Digio** (no credentials). **Off by default:** used only when `KYC_PROVIDER=digio` and the internal-tester pilot guard passes. Not wired into onboarding screens.

## Sources consulted
| # | Source | What it gave | Reliability |
|---|---|---|---|
| S1 | https://apis.io/apis/digio/digio-kyc-api/ | OpenAPI for KYC: servers, Basic auth, `POST /client/kyc/v2/request/with_template`, `GET /client/kyc/v2/{request_id}/response`, request/response fields | States it was harvested from Digio's own `api.digio.in/openapi.yaml`. The original could not be fetched (server error) |
| S2 | https://supportdesk.zohodesk.in/portal/en/kb/articles/digidocs-v2 | eSign create request fields and response fields; header `authorization: Basic Base64(client_id:client_secret)`; sandbox dashboard `ext-enterprise.digio.in` | Digio support knowledge base (endpoint URLs stripped in the public copy) |
| S3 | apis.io Digio e-Sign / eMandate listings (search snippets): `/v2/client/document/upload`, `/v3/client/mandate/create` with `customer_identifier`, `maximum_amount`, `auth_mode` (netbanking, debit_card, aadhaar, upi), `mandate_type` | Paths and some request fields | Harvested listings; the full schema was not retrievable |
| S4 | Public copies of Digio "Stateless API" PDF guides (scribd.com) and third-party integration notes (javajack.github.io broking-kyc) | Sandbox and production base URLs; `Authorization: Basic …` | Secondary |
| S5 | https://documentation.digio.in/ (digienvironments, digikyc/digilocker, digikyc/ckyc/api_integration, digisign, digicollect/nach) | — | **Not readable**: client-rendered pages return no content to a fetch. Obtain the API reference from Digio directly |

## Confirmed and implemented
| Item | Value | Sources |
|---|---|---|
| Hosts | sandbox `https://ext.digio.in`, production `https://api.digio.in` | S1, S4 |
| Auth | `Authorization: Basic base64(client_id:client_secret)` | S1, S2, S4 |
| KYC create | `POST /client/kyc/v2/request/with_template`. Request: `customer_identifier`\*, `template_name`\*, `customer_name`, `notify_customer`, `generate_access_token`. Response: `id` (KID…), `status`, `customer_identifier`, `actions[]`, `created_at` | S1 |
| KYC result | `GET /client/kyc/v2/{request_id}/response`. `status` ∈ requested, approval_pending, approved, rejected; `actions[{type, status, details}]`. Only `type` and `status` are read | S1 |
| eSign create | `POST /v2/client/document/upload` (JSON, `file_data` base64 PDF). Request: `signers[{identifier, name, sign_type, reason}]`, `expire_in_days` (≤90), `display_on_page`, `notify_signers`, `send_sign_link`, `generate_access_token`, `file_name`. Response: `id`, `agreement_status`, `signing_parties[{name, status, type, identifier, expire_on}]`, `access_token` | S2 (fields), S3 (path) |

**eSign is allowed only on the sandbox host.** Production host or production environment → `FinancialExecutionGate.assertOperationAllowed('ESIGN')`, which is locked.

## Not confirmed — methods throw `PROVIDER_MAPPING_UNCONFIRMED`
- Hosted KYC journey or redirect URL format (needed for `startDigiLockerSession`).
- DigiLocker completion semantics (`completeDigiLockerAuthorization`): Digio reports completion through the KYC result and webhooks.
- Aadhaar and DigiLocker field names inside `actions[].details` (`fetchEAadhaar`). Run `digio-smoke.ts --kyc` on the sandbox to capture the shape.
- Face match, liveness, bank penny-drop, name match, PAN verification, CKYC search/download.
- eNACH mandate: the request fields are partly known (S3) but the response is not. `createMandate` is also blocked first by the financial execution gate (COLLECTION), because eNACH activation is outside this project's authority.

## Interface mapping (Deepvue → Digio)
| Deepvue adapter | Digio adapter |
|---|---|
| `startDigiLockerSession` | unconfirmed (would be `createKycRequest` + hosted journey URL) |
| `completeDigiLockerAuthorization` | unconfirmed (Digio: poll `getKycResult` or webhook) |
| `fetchEAadhaar` | unconfirmed (`getKycResult` details mapping) |
| `faceMatch`, `liveness`, `verifyBankAccount`, `nameMatch`, `verifyPan` | unconfirmed |
| — | `createKycRequest`, `getKycResult`, `createSignRequest` (confirmed); `ckycSearch`, `createMandate` (unconfirmed / blocked) |

## Owner steps once Digio issues sandbox credentials
1. Put `DIGIO_CLIENT_ID`, `DIGIO_CLIENT_SECRET` and `DIGIO_KYC_TEMPLATE` (the DigiKYC template configured on the Digio dashboard) in `.env.local`. Leave `DIGIO_BASE_URL=https://ext.digio.in`.
2. Run `npx tsx scripts/ops/digio-smoke.ts`. It is a credential check and does not create anything.
3. Run `npx tsx scripts/ops/digio-smoke.ts --kyc` (sandbox only). Share `docs/implementation/phase-65/digio-smoke-shape.json`: it contains shapes only, no values. The unconfirmed mappings are then enabled from that evidence and Digio's API reference.
