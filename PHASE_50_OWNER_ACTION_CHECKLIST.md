# PHASE 50 — OWNER ACTION CHECKLIST

**Current Status:** `PHASE_50_PARTIALLY_COMPLETED — RUN COMMAND WORKS, DEPLOYMENT PENDING`

---

## 1. Enable Root/Admin Execution & Restore SSH (`129.225.77.49`)

OCI Compute Instance Run Command is **working** (`phase49-ping`, `phase50-diag-ssh`, `phase50-diag-app`, `phase50-diag-app2` all `SUCCEEDED`), but the agent user `ocarun` has `SUDO_NOPASSWD=NO` and SSH port 22 from `223.181.106.144` resets at `kex_exchange_identification`.

In **OCI Console -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell / Serial Console**:
1. Inspect root-only SSH state:
   ```bash
   sudo tail -n 50 /var/log/secure
   sudo sshd -T | grep -iE "persource|maxstartups|maxauthtries|allowusers"
   sudo fail2ban-client status sshd 2>/dev/null || true
   ```
2. Unban **only** the verified admin IP (`223.181.106.144`) or add a scoped `PerSourcePenaltyExemptList` entry for `223.181.106.144` (preserving all other SSH protections):
   ```bash
   sudo fail2ban-client set sshd unbanip 223.181.106.144 2>/dev/null || true
   ```
3. *(Optional, for automated Run Command deployments)* Grant scoped sudoers only if desired, or proceed directly via restored `opc` SSH.

---

## 2. Verify Backup & Deploy `bc2e259ef40428626ca1799b6c0676624db522df`

Once SSH (`opc@129.225.77.49`) is restored:
1. Verify `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` (`ls -lh`, `sha256sum`, `tar -tzf ... >/dev/null`) and create a fresh pre-deploy backup excluding `lendenclub_p2p.db` and `/etc/bankscart/bankscart.env`.
2. Deploy commit `bc2e259ef40428626ca1799b6c0676624db522df`, run Linux `npm ci --omit=dev` and Linux `npm run build` (`next build --webpack`), verify `pg`/`ioredis`/`zod` resolve, set `/var/www/bankscart/.deployed-sha`, and restart `bankscart.service`.
3. Verify:
   - `GET /api/health` -> `HTTP 200` (`appEnvironment: "staging"`, `sandboxMode: true`)
   - `GET /api/ready` -> `HTTP 200 READY` (`39/39` migrations, `REAL_REDIS`)
   - `GET /api/v1/admin/analytics` (unauth) -> `HTTP 401`
   - Or restore `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` if verification fails.

---

## 3. Security & Isolation Invariants

- Maintain `FINANCIAL_ENVIRONMENT=sandbox` and every `LIVE_*_ENABLED=false`.
- Do not modify `crm-server` or activate live financial transactions.
