# PHASE 56.4 — OWNER PREREQUISITES

> **RECONCILED / PARTIALLY SUPERSEDED (`2026-12-05T11:51:00+05:30`):**  
> Local `postgresql@16` (`16.16`), `terraform` (`v1.17.3`), and Git `origin` (`https://github.com/somijannu-code/BP2P.git`) have since been enabled. The remaining unresolved owner prerequisites (`gh` CLI install/browser login, isolated Neon dev `DATABASE_URL`, isolated Upstash dev `REDIS_URL`, staging allowlist, and 21 regulatory evidence categories) are tracked in [PHASE_56_5_PHASE_56_4_RECONCILIATION.md](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/implementation/phase-56.5/PHASE_56_5_PHASE_56_4_RECONCILIATION.md) and [PHASE_56_5_FINAL_REPORT.md](file:///Users/apple/Downloads/lendenclub-p2p-platform/docs/implementation/phase-56.5/PHASE_56_5_FINAL_REPORT.md).

**Historical Snapshot (`2026-12-05T11:18+05:30`) Status:** `OWNER_INPUT_REQUIRED`  
**Blocking Phase 56.4 Execution:** All 3 environment options (A: CI runner, B: local/remote toolchain workstation, C: local Docker) are unavailable without owner action.

---

## 1. Exact Owner Action Checklist to Unblock Verification (Choose One Option)

### Option A — Authorized GitHub Actions / Isolated CI Runner (Recommended)
1. Authorize and provide the target Git remote URL (`git remote add origin <APPROVED_REPO_URL>`), push access, and confirm `.github/workflows/` CI runner secrets policy (note: CI PostgreSQL 16 + Redis service containers require no production secrets).
2. Add a pinned Terraform CLI (`1.x` with SHA-256 checksum verification), Docker PG16 DR test, Redis + PG16 UAT job, and `terraform fmt/init/validate/plan` job to CI.

### Option B / C — Explicit Authorization on This Workstation
1. Authorize installing verified tools via Homebrew / official signed installers:
   - Docker Desktop / Colima (`docker`), **or** native `postgresql@16` (`psql`, `pg_dump`, `pg_restore`, `postgres`, `initdb`) + `redis` (`redis-server`, `redis-cli`), **and** pinned `terraform` (with official HashiCorp SHA-256 verification).

---

## 2. Tracked Pre-Existing Open Owner Items (Still Pending Verification)

1. **15 Dev-Only Dependency Vulnerabilities:** `1` critical (`cross-spawn`, Windows-only), `4` high, `10` moderate (requires breaking `eslint@10` flat-config PR; `npm audit --omit=dev` = `0` prod vulnerabilities).
2. **Phase 42 Credential Rotation:** Provider-side rotation verification for Neon `DATABASE_URL` and Upstash `REDIS_URL` (`OWNER_INPUT_REQUIRED`).
3. **Staging Nginx & Firewalld Allowlist:** Authorize updating `223.181.106.144` -> `223.181.105.75` (or static VPN/CIDR) in `/etc/nginx/conf.d/bankscart.conf` and `firewalld`.
4. **External Alert Delivery & OCI Vault Runtime:** Supply authorized alert webhook/SIEM endpoint and authorize OCI production Vault provisioning when ready.
5. **All 21 Regulatory Evidence Categories:** Remain `PENDING_INSPECTION` (no RBI CoR, >= ₹2 Cr NOF CA certificate, Trustee agreement, Board approvals, CIC membership, DPDP records, or provider contracts inspected yet).
