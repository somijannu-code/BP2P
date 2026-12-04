# PHASE 47 — STAGING DEPLOYMENT RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**Starting Git SHA:** `e9e7a2e2faea6e2fb0656e30b545fe7e492cd7c2`  
**Target Release SHA:** `bc2e259ef40428626ca1799b6c0676624db522df`  
**Staging IP:** `129.225.77.49`  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. SSH Recovery & Staging State

- **SSH Attempt (`ssh -M -S /tmp/bankscart-ssh.sock ... opc@129.225.77.49`):** Returned `Connection closed by 129.225.77.49 port 22` (exit `255`). Per Phase 47 Section 2, repeated SSH retries were stopped immediately to avoid extending host-side SSH penalties/bans.
- **Current Reachable Staging HTTP State (`http://129.225.77.49`):**
  - `/api/health`: **HTTP 200** (`status: "UP"`, `instanceId: "pid-107719"`, `uptimeSeconds: 5517`, `sandboxMode: true`)
  - `/api/ready`: **HTTP 500** (caused by Phase 46's initial `npm install --omit=dev next@16.5.0` pruning `pg`/`ioredis` before `bc2e259ef40428626ca1799b6c0676624db522df` moved them to `dependencies`).
- **Pre-Phase-46 Rollback Archive:** `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` (`235M`, verified in Phase 46; remote checksum re-verification blocked by SSH).

---

## 2. Exact Owner Recovery Steps (Via OCI Serial Console or Unblocked Admin IP)

1. Access `129.225.77.49` via **OCI Console -> Compute -> Instance -> Console Connection (Serial Console)** or an unblocked admin IP and inspect `/var/log/secure` / `systemctl status sshd`.
2. Deploy `bc2e259ef40428626ca1799b6c0676624db522df` (`git archive` + webpack `.next`), run:
   ```bash
   cd /var/www/bankscart && sudo env PATH=/usr/local/bin:$PATH /usr/local/bin/npm ci --omit=dev
   echo "bc2e259ef40428626ca1799b6c0676624db522df" | sudo tee /var/www/bankscart/.deployed-sha >/dev/null
   sudo chown -R bankscart:bankscart /var/www/bankscart
   sudo systemctl restart bankscart.service
   sudo /var/www/bankscart/scripts/ops/bankscart-ops-check.sh
   ```
3. **Or Immediate Rollback to `3e9f6081843ba9dca36035ed0bc8b9878255ada0`:**
   ```bash
   sudo tar -xzf /var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz -C /var/www/bankscart
   sudo systemctl restart bankscart.service
   ```

---

**Final Acceptance:** `PHASE_47_BLOCKED — STAGING DEPLOYMENT OR TECHNICAL FAILURE`
