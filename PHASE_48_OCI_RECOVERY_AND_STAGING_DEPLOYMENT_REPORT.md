# PHASE 48 — OCI CONSOLE RECOVERY & STAGING DEPLOYMENT REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**Starting Git SHA:** `57561ae9d0cab73d5aa3a8f29b41a18de686513a`  
**Target Release SHA:** `bc2e259ef40428626ca1799b6c0676624db522df`  
**Previous Known-Good SHA:** `3e9f6081843ba9dca36035ed0bc8b9878255ada0`  
**Staging IP:** `129.225.77.49`  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. OCI Recovery Status & SSH Root Cause

- **OCI Console / Serial Console Access:** Not available from this local agent environment (`oci` CLI not configured locally; SSH to `129.225.77.49:22` closed immediately in Phase 47 with `Connection closed by 129.225.77.49 port 22`). Per Phase 48 rules, no repeated SSH retries were attempted.
- **Root Cause:** Host-side OpenSSH `PerSourcePenalties` / `fail2ban` / IP restriction on `129.225.77.49:22` accumulated during Phase 46 SSH disconnects, preventing automated SSH deployment of `bc2e259ef40428626ca1799b6c0676624db522df` after `pg`/`ioredis`/`zod` were moved to `dependencies`.

---

## 2. Owner OCI Serial Console Recovery Procedure

1. Open **OCI Console -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell / Serial Console**.
2. Inspect SSH & security state without disabling SSH protections globally:
   ```bash
   sudo systemctl status sshd --no-pager
   sudo tail -n 50 /var/log/secure
   sudo grep -i -E "PerSourcePenalties|AllowUsers|MaxStartups" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/* 2>/dev/null
   sudo fail2ban-client status sshd 2>/dev/null || true
   sudo firewall-cmd --list-all
   ```
3. Unban only the verified owner/admin IP if blocked by `fail2ban` (`sudo fail2ban-client set sshd unbanip <ADMIN_IP>`) or add only the verified admin IP to `PerSourcePenaltyExemptList` / firewalld rich rules.

---

## 3. Backup Verification & Deployment / Rollback Commands

- **Verify Rollback Archive First:**
  ```bash
  ls -lh /var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz
  sha256sum /var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz
  tar -tzf /var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz >/dev/null && echo OK
  ```
- **Create Fresh Pre-Change Backup:**
  ```bash
  sudo tar --exclude=node_modules --exclude=.next/cache --exclude=.git -czf /var/backups/bankscart-predeploy/pre-phase48-backup.tar.gz -C /var/www/bankscart .
  ```
- **Deploy Exact Target Commit (`bc2e259ef40428626ca1799b6c0676624db522df`):**
  Upload `git archive` of `bc2e259ef40428626ca1799b6c0676624db522df` (excluding `lendenclub_p2p.db`) and matching webpack `.next`, then:
  ```bash
  cd /var/www/bankscart
  sudo env PATH=/usr/local/bin:$PATH /usr/local/bin/npm ci --omit=dev
  node -e "require('pg'); require('ioredis'); require('zod'); console.log('RUNTIME_DEPS_OK')"
  echo "bc2e259ef40428626ca1799b6c0676624db522df" | sudo tee /var/www/bankscart/.deployed-sha >/dev/null
  sudo chown -R bankscart:bankscart /var/www/bankscart
  sudo systemctl restart bankscart.service
  sudo /var/www/bankscart/scripts/ops/bankscart-ops-check.sh
  ```
- **Mandatory Rollback (if target fails):**
  ```bash
  sudo tar -xzf /var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz -C /var/www/bankscart
  sudo systemctl restart bankscart.service
  ```

---

**Final Result:** `PHASE_48_BLOCKED — OCI RECOVERY OR STAGING FAILURE`
