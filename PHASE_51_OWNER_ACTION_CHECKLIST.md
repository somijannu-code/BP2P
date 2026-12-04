# PHASE 51 — OWNER ACTION CHECKLIST

**Current Status:** `PHASE_51_BLOCKED — OWNER PRIVILEGED ACCESS REQUIRED`

---

## 1. Restore Privileged Access via OCI Serial Console (`129.225.77.49`)

Because `ocarun` has `SUDO_NOPASSWD=NO` and SSH port `22` is being dropped by `MaxStartups` throttling / host-side SSH protections during external brute-force scans:

1. Open **OCI Console (`ap-hyderabad-1`) -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell / Serial Console**.
2. Inspect root-only SSH state:
   ```bash
   sudo tail -n 50 /var/log/secure
   sudo sshd -T | grep -iE "persource|maxstartups|maxauthtries|allowusers"
   sudo fail2ban-client status sshd 2>/dev/null || true
   sudo firewall-cmd --list-all
   ```
3. Unban only the verified admin IP (`223.181.106.144`) and add a scoped `PerSourcePenaltyExemptList` / `fail2ban` ignoreip for `223.181.106.144/32` (and tune `MaxStartups` / fail2ban banning for external scanners without disabling SSH security globally):
   ```bash
   sudo fail2ban-client set sshd unbanip 223.181.106.144 2>/dev/null || true
   ```
4. *(Optional, if automating future deploys via OCI Run Command)* Install [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh) as `root:root` mode `0750` at `/usr/local/sbin/bankscart-runcommand-deploy`, create `/etc/sudoers.d/102-bankscart-runcommand-deploy`:
   ```text
   ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy *
   ```
   and validate before applying:
   ```bash
   sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy
   ```

---

## 2. Backup, Deploy `bc2e259ef40428626ca1799b6c0676624db522df`, and Verify

Once privileged access is open:
1. Take a fresh pre-deploy backup (never overwriting `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz`).
2. Deploy commit `bc2e259ef40428626ca1799b6c0676624db522df` (preserving `/etc/bankscart/bankscart.env` and `/var/www/bankscart/lendenclub_p2p.db`), run Linux `npm ci --omit=dev`, verify `pg`/`ioredis`/`zod` resolve, run Linux `npm run build` (`next build --webpack`), update `.deployed-sha`, and restart `bankscart.service`.
3. Verify `/api/health` (`200`), `/api/ready` (`200 READY`, PostgreSQL `UP`, `39/39` migrations, Redis `UP` / `REAL_REDIS`), and `/api/v1/admin/analytics` (`401`). If any check fails, restore `pre-phase46-3e9f608.tar.gz`.
4. Keep `FINANCIAL_ENVIRONMENT=sandbox` and all `LIVE_*_ENABLED=false`; do not modify `crm-server`.
