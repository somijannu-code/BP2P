# PHASE 40 — CREDENTIAL INCIDENT RESPONSE, NEON ROTATION & UPSTASH REDIS ACTIVATION REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**Staging Endpoint:** `http://129.225.77.49`  
**Financial Environment:** `sandbox` (all live financial execution gates **LOCKED**)

---

## 1. Commit & Deployment SHAs

- **Starting Git SHA:** `269f8ea11a87dccfcc1ca235d7bb0c429a56cd93` (`chore(phase39): audit Neon rotation workflow and verify staging baseline`)
- **Staging Deployed SHA:** `3e9f6081843ba9dca36035ed0bc8b9878255ada0` (unchanged; no code change or redeploy performed)
- **Final Git SHA:** Committed with `PHASE_40_CREDENTIAL_ROTATION_AND_UPSTASH_REDIS_ACTIVATION_REPORT.md` (see commit output)

---

## 2. Credential Incident Response & Revocation Status

- **Chat-Exposed Credentials Handling:** Any Neon or Upstash credentials referenced as exposed in chat were treated as compromised and were **never** used, copied, repeated, stored, or injected.
- **Neon Exposed-Credential Revocation & New Rotation Status:** **UNVERIFIED / NOT EXECUTED via secure server workflow.** No replacement Neon `DATABASE_URL` was supplied through hidden stdin (`bankscart-cutover-and-rotate.sh rotate-db-url`).
  - *Live Staging Observation:* `http://129.225.77.49/api/ready` returned `NOT_READY` (`database.status: "DOWN"`, `latencyMs: 3001–3841`, `READINESS_DB_CHECK_FAILED` in `journalctl`), which is consistent with either the old Neon credential having been invalidated in the Neon Console or a DB connectivity failure.
- **Upstash Old-Token Revocation & New Redis Integration Status:** **UNVERIFIED / NOT EXECUTED.** No regenerated Upstash credential was supplied via secure server-side injection.
- **Redis Protocol Inspection (`src/lib/infra/redis.ts`):** The application uses `ioredis` (`new Redis(redisUrl, ...)`) and requires a native Redis / TLS connection string via **`REDIS_URL`** (`rediss://default:<TOKEN>@<HOST>:<PORT>`). It does **not** consume `UPSTASH_REDIS_REST_URL` or `UPSTASH_REDIS_REST_TOKEN`.

---

## 3. Sanitized Staging Health & Readiness Output

- **`/api/health` (`http://129.225.77.49/api/health`):** `HTTP 200`, `status: "UP"`, `instanceId: "pid-101137"`, `appEnvironment: "staging"`, `sandboxMode: true`
- **`/api/ready` (`http://129.225.77.49/api/ready`):** `NOT_READY` (`database.status: "DOWN"`, `migrations.status: "DOWN"`, `redis.status: "NOT_CONFIGURED"` / `MOCK_DEV_ONLY`, `financialReadiness.liveFinancialExecutionAllowed: false`, `isCompletelyLocked: true`)
- **`/api/v1/admin/analytics` (unauthenticated):** `HTTP 401`
- **Journal Logs:** Sanitized `journalctl -u bankscart.service -n 20` showed `READINESS_DB_TRANSIENT_RETRY` followed by `READINESS_DB_CHECK_FAILED` with zero credentials logged.

---

## 4. Test & Build Results (Local Isolated PGlite)

*(Note: Local tests use isolated embedded PGlite and `ioredis-mock` where applicable, not live Neon or live Upstash Redis.)*
- **Full `npm test`:** **PASS** (`Total Assertions Passed: 2220`, `Total Assertions Failed: 0`, `19059 ms`)
- **Phase 37 Handoff Tests (`npx tsx tests/phase-37-handoff/owner-input-preflight.test.ts`):** **PASS** (`3 passed, 0 failed`)
- **`npx tsc --noEmit`:** **PASS** (0 errors)
- **`npm run lint`:** **PASS** (0 errors; existing React hook `exhaustive-deps` warnings only)
- **`npm run build`:** **PASS** (Next.js 14.2.15 production build succeeded; 90/90 static pages generated)
- **Live Neon Connectivity & Live Redis Integration:** **NOT PASSING / NOT EXECUTED** (awaiting secure replacement credentials).

---

## 5. Backup, Rollback & SQLite Hash Status

- **Backup & Rollback Status:** Preserved on staging (`/var/backups/bankscart-predeploy/pre-phase38-58561eb.tar.gz`, `pre-phase35-c51b335.tar.gz`, `pre-phase32-51b5c86.tar.gz`).
- **SQLite Hash (`lendenclub_p2p.db`):** `bbf34ee242919bd16c937ea74847eedea7e2329580d5ff5f052941a338f966b5` (unchanged bit-for-bit).

---

## 6. Regulatory & Financial Approval Verification Checklist

Owner statement alone does not unlock technical financial gates. Independent documentary evidence is required for every item below:

| # | Gate / Requirement | Required Supporting Record | Responsible Owner | Verification Status | Expiry / Renewal |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | RBI NBFC-P2P Registration | Official RBI Certificate of Registration (CoR) document | Compliance / Legal | `PENDING_VERIFICATION` | Per RBI CoR terms & annual compliance |
| 2 | Minimum ₹2 Crore NOF | Chartered Accountant Net Owned Fund certificate | Finance / Statutory Auditor | `PENDING_VERIFICATION` | Semi-annual / annual audit cycle |
| 3 | Dual Escrow Arrangement | Executed ICICI Trustee Services Ltd (or approved bank) escrow agreement & live credentials | Treasury / Legal | `PENDING_VERIFICATION` | Per trustee agreement term |
| 4 | NPCI eNACH / Collections | Live sponsor-bank & NPCI API onboarding sign-off | Payments / Operations | `PENDING_VERIFICATION` | Annual security / NPCI recertification |
| 5 | Aadhaar eSign / eKYC | Licensed ASP / KUA production onboarding & UIDAI/CCA compliance sign-off | Legal / Security | `PENDING_VERIFICATION` | Annual audit |
| 6 | Apache Fineract Core GL | Isolated production Fineract instance & reconciliation sign-off | Engineering / Finance | `PENDING_VERIFICATION` | Continuous reconciliation |
| 7 | Management Go-Live Sign-Off | Signed Board/Management authorization for `FINANCIAL_ENVIRONMENT=production` | Executive / Compliance | `PENDING_VERIFICATION` | Per release governance |

- **Current Financial Gate Status:** `FINANCIAL_ENVIRONMENT=sandbox`; all `LIVE_*_ENABLED` flags `false`; all live financial execution gates **LOCKED**.

---

## 7. Remaining Production Infrastructure Blockers & Next Owner Action

- **Remaining Blockers:**
  1. Staging Neon `DATABASE_URL` rotation via hidden stdin (and confirmation old exposed password is revoked)
  2. Regenerated Upstash native TLS `REDIS_URL` (`rediss://...`) injected into `/etc/bankscart/bankscart.env`
  3. Isolated production `PROD_DATABASE_URL`, S3 backup (`BACKUP_S3_*` + `BACKUP_ENCRYPTION_KEY`), OCI Reserved IP, confirmed domain + DNS `A` record + HTTPS cutover, OIDC, SMTP, SMS/OTP, and monitoring webhook
- **Exact Next Owner Action:**
  1. Confirm the exposed Neon password and Upstash token have been revoked/regenerated in their consoles.
  2. On `129.225.77.49`, inject the new Neon `DATABASE_URL` securely via hidden stdin:
     ```bash
     sudo bash /var/www/bankscart/scripts/ops/bankscart-cutover-and-rotate.sh rotate-db-url
     ```
  3. Inject the regenerated Upstash native TLS `REDIS_URL` (`rediss://...`) into `/etc/bankscart/bankscart.env` (`chmod 600`) and restart `bankscart.service`.
- **Recommended Phase 41:** Verify Neon rotation recovery (`/api/ready` -> `200 READY`, `39/39` migrations), verify live Upstash `REDIS_URL` (`REAL_REDIS` in `/api/ready`), and continue production infrastructure provisioning while keeping `FINANCIAL_ENVIRONMENT=sandbox`.

---

**Acceptance Status:** `BLOCKED — CREDENTIAL SECURITY ISSUE`
