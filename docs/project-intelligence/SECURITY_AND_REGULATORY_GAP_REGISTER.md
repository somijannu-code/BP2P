# Security and Regulatory Gap Register

Updated 23 Dec 2026. Status: **production NO-GO**. Sandbox controls verified: `FINANCIAL_ENVIRONMENT=sandbox`, all 11 `LIVE_*_ENABLED=false` (checked in `.env.local` as true/false only, 21 Dec).

## A. Security — open
| # | Gap | Evidence | Risk | Resolution | Owner |
|---|---|---|---|---|---|
| S1 | Document vault keys not set in the sandbox `.env.local` | Secrets now fail closed (`lib/security/vault-keys.ts`); uploads, file links and servicing evidence return 503 until set | Feature unavailable (safe) | Set `DOCUMENT_VAULT_MASTER_KEY`, `DOCUMENT_VAULT_TOKEN_SECRET`; run `scripts/ops/vault-rekey.ts` (dry run, then `--apply`); see `docs/operations/VAULT_KEYS.md` | Owner |
| S2 | Marketplace listing GETs readable without sign-in | ROUTE_AUTH_MATRIX OPEN (zero-PII fields) | Information exposure (low) | Decide; recommended: signed-in lender or staff | Owner |
| S3 | Deepvue workflow webhook unsigned | ROUTE_AUTH_MATRIX OPEN; body not trusted, run re-read from Deepvue, throttled | Spoofed callbacks (mitigated) | Ask Deepvue for signature/shared secret | External |
| S4 | Malware scanning not configured | Files recorded `SKIPPED` (never CLEAN); ClamAV adapter ready | Unscanned uploads | Run clamd, set `CLAMAV_HOST/PORT` | Owner |
| S5 | Migration 066 (KYC file storage) not applied on Neon | Evidence folder shows Neon at 065 | Uploads keep metadata only until applied | `neon-migrate-with-backup.ts --apply --expect=066` | Owner |
| S6 | KMS/HSM not integrated; keys in env | `document-vault.ts` | Key custody | Cloud KMS before production | Owner/Eng |
| S7 | No monitoring/alerting configured | `ALERT_WEBHOOK_URL` unset; no APM | Late incident detection | Alert webhook + Sentry/OTel | Owner |
| S8 | Backups owner-run only | scripts/ops; evidence per migration | Recovery gaps | Scheduled encrypted backups to object storage | Owner |
| S9 | Agreement text returned unmasked to lenders (existing) | `api/v1/agreements/[id]`; PDF same scope | Identity disclosure after consent only | Review against RBI disclosure rule | Compliance |
| S10 | Manual Postgres suites not in CI | `docs/testing/MANUAL_SUITES.md` (4 suites) | Concurrency regressions unseen | Add CI job with real Postgres | Eng |
| S11 | Independent IS audit and penetration test not done | — | Unknown vulnerabilities | Commission before go-live | Board/External |
| S12 | Data stored outside India: Neon database in us-east-2 (Ohio); Upstash region to confirm | `/api/ready` `databaseOutsideIndia: true`; staging preflight `DATA_RESIDENCY_INDIA` FAIL; Neon offers no Indian region | Breach of RBI P2P Directions 2025 para 22(10) once real participants are onboarded; one real person's KYC data is already there | Move to PostgreSQL in India with `scripts/ops/neon-move-to-india.ts`; Upstash Mumbai-primary; app server in India for production. `docs/operations/DATA_RESIDENCY_INDIA.md` | Owner |

Closed since 5 Dec (verified by tests): CI YAML failure; admin KYC 500; registration account takeover; hard-coded secret fallbacks; RBAC unknown errors as 403; commitment routes' login-id fallback; servicing loan read/repay scope; open PAN/bank verify route; throttles on recovery/sign-up/verification/webhook; raw 5xx error text; dependency vulnerabilities (npm audit 0).

## B. Regulatory prerequisites (block any live operation)
All categories in `src/lib/compliance/regulatory-evidence-registry.ts` are **PENDING_INSPECTION**; no evidence documents are on file. Nothing below may be invented or marked approved.

| Item | Status |
|---|---|
| RBI NBFC-P2P Certificate of Registration; NOF ₹2 crore | Not on file |
| Board commencement approval; Board-approved matching, KYC/AML, credit, pricing policies | Not on file (pricing, servicing, eligibility encoded as DRAFT/PROVISIONAL) |
| Bank-promoted trustee; Lenders' and Borrowers' escrow accounts; sponsor bank (eNACH/UPI) | Not on file |
| CIC memberships and reporting arrangement; bureau agreements | Not on file; CIC reporting NOT_IMPLEMENTED |
| CKYC (CERSAI) access; live KYC vendor contracts and DPAs (data residency) | Not on file |
| eSign provider contract | Not on file |
| Grievance Redressal Officer / Principal Nodal Officer | "To be appointed" |
| DPDP compliance record; BCP / DR policy; cybersecurity assessment; vendor and outsourcing agreements | Not on file. The software side of the BCP (para 56/58 servicing register, dual control, encrypted export) is built (Phase 87); the Board-approved plan, the successor servicer and its agreement are not |
| Quarterly statements to the RBI Regional Office (para 75) | The platform produces the loans, escrow funds and complaints statements (Phase 88; sandbox figures not for filing). The leverage ratio (75(4)) must come from the company accounts. Nothing to file before registration |
| Statutory NPA prudential norms; TDS on lender interest; fee collection route; T+1 calendar basis; prepayment policy; penal charges | Board/legal decisions pending |

## C. Compliance confirmations requested
- Exposure-cap reading (outstanding principal on paid-out loans, closed loans 0) — `lib/lender-commitment/exposure-service.ts`.
- Overdue statistics access for COLLECTIONS, COMPLIANCE, AUDITOR (currently refused; menu hidden).
