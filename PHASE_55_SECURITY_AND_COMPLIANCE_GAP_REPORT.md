# PHASE 55 — SECURITY AND COMPLIANCE GAP REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Verified Baseline:** `bc2e259ef40428626ca1799b6c0676624db522df` (`2026-12-04T14:24:33Z`)

---

## 1. Workstream 3 Findings (Evidence, Status, Risk & Owner Action)

| Domain | Observed Evidence | Status | Risk | Required Owner Action |
| :--- | :--- | :--- | :--- | :--- |
| **SSH & Host Firewall** | Staging `firewalld` restricts TCP `22` to `223.181.106.144/32`; `sshd` active; `opc` uses ED25519 key. However, shared `subnet-crm-server` still permits `0.0.0.0/0` TCP `22`, and dynamic ISP IP rotation can interrupt access (observed `19:55:14` reset). | **STAGING MITIGATED / PROD BLOCKED** | **MEDIUM** | Use OCI Bastion / WireGuard VPN / static corporate CIDR in dedicated production VCN. |
| **IAM & Least Privilege** | `ocarun` has wildcard-free `/etc/sudoers.d/102-bankscart-runcommand-deploy` (`diag`, `deploy-target`, `rollback`) + instance-scoped `bankscart-staging-runcommand-dg`. `opc` still has `NOPASSWD: ALL`. | **PARTIAL** | **MEDIUM** | Restrict production admin SSH / sudo with MFA/Bastion & audit logging. |
| **Secrets Management & Rotation** | `/etc/bankscart/bankscart.env` (`0600`) holds static secrets. Phase 42 Neon & Upstash credentials transmitted in chat remain pending verified provider-side rotation. Cloud KMS (`Cloud KMS=NOT_INTEGRATED`) is absent. | **BLOCKED** | **CRITICAL** | Rotate Phase 42 Neon & Upstash credentials immediately via provider consoles; migrate production secrets to OCI Vault / KMS. |
| **TLS & Certificate Lifecycle** | Nginx serves HTTP port `80` only on `129.225.77.49`; no TLS (`443`), no Certbot/ACME or OCI LB cert rotation. | **BLOCKED** | **CRITICAL** | Terminate TLS 1.2/1.3 with automated certificate renewal before any external/production traffic. |
| **Auth, RBAC & Admin Access** | `/api/v1/admin/analytics` unauth returns `HTTP 401`; TOTP MFA active; `ENABLE_DEV_PERSONA_SWITCH=false`. `oidcExternalIdpStatus=NOT_CONFIGURED`. | **STAGING READY / PROD PARTIAL** | **MEDIUM** | Configure enterprise `OIDC_*` IdP for production staff SSO if required. |
| **Audit Logs & Secret Safety** | Immutable `audit_events` migration `018` present; `StructuredLogger` + `/etc/bankscart/bankscart.env` redaction enforced; no centralized off-box log sink. | **PARTIAL** | **MEDIUM** | Ship `journalctl` / Nginx / audit logs to immutable off-box SIEM / OCI Logging. |
| **Encryption at Rest & Transit** | AES-256-GCM BYTEA vault active (`DOCUMENT_VAULT_MASTER_KEY`, `ENCRYPTION_MASTER_KEY`); `pg` logs TLS warning (`sslmode=verify-full` recommended); Nginx lacks TLS. | **PARTIAL** | **HIGH** | Enforce TLS on Nginx + `sslmode=verify-full` on PostgreSQL + OCI Vault/KMS key custody. |
| **Dependency Vulnerability Scanning** | `npm audit --omit=dev`: **`0` vulnerabilities** (critical/high resolved by Next.js `16.5.0`). Full dev tree `npm audit`: `11` vulnerabilities (`1` critical `cross-spawn`, `4` high `@next/eslint-plugin-next`, `eslint-config-next`, `glob`, `tar`, `6` moderate). | **PROD CLEAN / DEV PENDING** | **LOW** | Upgrade dev ESLint toolchain (`eslint-config-next` / `eslint` 9) in a scheduled maintenance PR. |
| **Financial Gate & Regulatory Evidence** | `FinancialExecutionGate` (`src/lib/safety/execution-gate.ts`) fail-closed: `FINANCIAL_ENVIRONMENT=sandbox`, all `11` `LIVE_*_ENABLED=false`, `isCompletelyLocked: true`. Owner stated regulatory/financial approvals are complete, **but** documentary RBI CoR, >= ₹2 Cr NOF CA certificate, Trustee agreement, and DPDP evidence are **not** present in repository/vault (`rbiCertificateOfRegistrationGranted: false`, `minimumNof2CroreVerified: false`). | **BLOCKED (PENDING DOCUMENTARY EVIDENCE)** | **CRITICAL** | Attach verified RBI CoR, >= ₹2 Cr NOF CA certificate, Trustee & Board approval artifacts before any production financial unlock. |

**Classification Contribution:** `PRODUCTION_READINESS_BLOCKED`
