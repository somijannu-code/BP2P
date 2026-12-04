# PHASE 49 — OWNER ACTION CHECKLIST

**Current Phase 49 Status:** `PHASE_49_BLOCKED — OWNER OCI CONSOLE ACCESS REQUIRED`

---

## 1. Immediate Action: Restore Authorized OS Access to `bankscart-staging-app-01` (`129.225.77.49`)

Because OCI security lists already allow TCP port `22`, `crm-server` must remain untouched, and OCI Run Command dynamic-group authorization (`bankscart-staging-runcommand-dg` + `bankscart-staging-runcommand-policy`) created in Phase 49 has not yet executed queued commands, choose **either** Route A or Route B below:

### Route A — Check Whether OCI Run Command Has Propagated (No Reboot Required)
Wait up to 30 minutes from `2026-12-04T09:14Z` (creation of `bankscart-staging-runcommand-dg`) and re-check queued diagnostic command `phase49-ping`, **or** run Route B immediately for instant access.

### Route B — Owner OCI Console / Serial Console Recovery (Instant)
1. In **OCI Console** (`ap-hyderabad-1`), open **Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell connection** (Serial Console). *(Note: an unconfigured OS login password on Oracle Linux requires owner-authorized single-user boot only if no local console password is set.)*
2. Once logged in on the host, inspect SSH & `bankscart.service` state **before** changing anything:
   ```bash
   sudo systemctl status sshd --no-pager
   sudo tail -n 60 /var/log/secure
   sudo grep -rnE "PerSource|MaxAuthTries|MaxStartups|AllowUsers" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/ 2>/dev/null
   sudo fail2ban-client status sshd 2>/dev/null || true
   sudo firewall-cmd --list-all
   sudo cat /var/www/bankscart/.deployed-sha
   sudo journalctl -u bankscart.service -n 40 --no-pager
   ls -ld /var/www/bankscart/node_modules/{pg,ioredis,zod}
   ```
3. Unban **only** the verified admin IP (`223.181.106.144` or your current public IP) or add it to `PerSourcePenaltyExemptList`; restart `oracle-cloud-agent` (`sudo systemctl restart oracle-cloud-agent`) so OCI Run Command picks up the new dynamic group immediately:
   ```bash
   sudo fail2ban-client set sshd unbanip 223.181.106.144 2>/dev/null || true
   sudo systemctl restart oracle-cloud-agent
   ```
   *(Do **not** disable SSH security globally or clear all bans indiscriminately.)*

---

## 2. Verify Backup & Deploy `bc2e259ef40428626ca1799b6c0676624db522df` (Once Shell Access Is Active)

1. Verify `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` (`sha256sum` + `tar -tzf ... >/dev/null`) and capture a fresh pre-change backup of `/var/www/bankscart`.
2. Deploy commit `bc2e259ef40428626ca1799b6c0676624db522df` (preserving `lendenclub_p2p.db` and `/etc/bankscart/bankscart.env`), run Linux `npm ci --omit=dev` and Linux `npm run build` (`next build --webpack`), update `/var/www/bankscart/.deployed-sha`, and restart `bankscart.service`.
3. Confirm:
   - `GET /api/health` -> `HTTP 200` (`appEnvironment: "staging"`, `sandboxMode: true`)
   - `GET /api/ready` -> `HTTP 200 READY` (`39/39` migrations, `REAL_REDIS`)
   - `GET /api/v1/admin/analytics` (unauthenticated) -> `HTTP 401`
   - `scripts/ops/bankscart-ops-check.sh` passes
   - Or restore `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` immediately if verification fails.

---

## 3. Remaining Pre-Cutover Items (After Staging Is Restored)

- Rotate Neon PostgreSQL & Upstash Redis credentials via consoles and inject directly on staging (`rotate-db-url` and `/etc/bankscart/bankscart.env` over SSH).
- Supply production secrets & infra inputs securely (`PROD_DATABASE_URL`, `BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`, `OCI_RESERVED_IP`, `MAIN_DOMAIN`, OIDC/SMTP/SMS/monitoring credentials) and documentary RBI CoR/NOF/escrow/eSign/eNACH evidence.
- Keep `FINANCIAL_ENVIRONMENT=sandbox` and every `LIVE_*_ENABLED=false` throughout.
