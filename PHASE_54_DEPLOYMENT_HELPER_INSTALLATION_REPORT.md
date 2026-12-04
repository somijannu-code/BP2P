# PHASE 54 — DEPLOYMENT HELPER INSTALLATION REPORT

**Helper Source:** [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh)  
**Installed Path:** `/usr/local/sbin/bankscart-runcommand-deploy`  
**Sudoers Policy:** `/etc/sudoers.d/102-bankscart-runcommand-deploy`

---

## 1. Verification, Installation & Sudoers Validation

1. **Initial Staged Helper Check (`2026-12-04T11:23:11Z`):**
   - Both local and `/tmp/bankscart-runcommand-deploy.sh` matched `57980758aed5a4cf2d894fae77ec592e64ce96ecbdb8c886fbdc8c05f2b48924` (`LOCAL_BASH_SYNTAX_OK`, `REMOTE_BASH_SYNTAX_OK`).
   - Installed at `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, mode `0750`), `/tmp/bankscart-runcommand-deploy.sh` removed.
2. **Sudoers Configuration (`2026-12-04T11:23Z`):**
   - `/etc/sudoers.d/102-bankscart-runcommand-deploy` (`root:root`, `0440`) permits `ocarun` only:
     - `/usr/local/sbin/bankscart-runcommand-deploy diag`
     - `/usr/local/sbin/bankscart-runcommand-deploy deploy-target`
     - `/usr/local/sbin/bankscart-runcommand-deploy rollback`
   - `sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy`: `parsed OK`.
   - `sudo -u ocarun sudo -n /usr/local/sbin/bankscart-runcommand-deploy diag`: `exit 0`.
   - `sudo -u ocarun sudo -n /usr/local/sbin/bankscart-runcommand-deploy unban-ip 1.2.3.4`: `REJECTED_UNAPPROVED_OP_OK`.
   - Existing `opc` (`NOPASSWD: ALL`) sudo policy was left unchanged.
3. **Helper Refinement During Linux Build (`2026-12-04T14:10Z`):**
   - Updated [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh) for: `pipefail`-safe `git get-tar-commit-id`, `.env.*.example` / tracked `lendenclub_p2p.db` handling in `verify_archive_safety`, `NODE_OPTIONS="--max-old-space-size=1024"` for the 498 MiB VM webpack build, and `npm ci --ignore-scripts` (avoiding `redis-memory-server` postinstall hang while keeping `serverExternalPackages` `@electric-sql/pglite` and `better-sqlite3` from `package-lock.json`).
   - Final synced helper SHA-256 (`root:root`, `0750`, `8315` bytes): `408130024ae78ad3daaeec007ec6b3224b67e33b1f036cde2723abbb8dc84c1f`.

**Final Status:** `PHASE_54_STAGING_DEPLOYED_AND_VERIFIED`
