# PHASE 54 — DEPLOYMENT HELPER INSTALLATION REPORT

**Helper Source:** [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh)  
**Target Install Path:** `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, mode `0750`)  
**Target Sudoers File:** `/etc/sudoers.d/102-bankscart-runcommand-deploy`

---

## 1. Installation Status

- **Installed on `bankscart-staging-app-01`?** **NO** (owner Cloud Shell Serial Console key `SHA256:G1tjHkSp8F9iq8N6YoeYpPUsSnnLGF1n43qvlnvwd4A` is browser-only; SSH to `opc@129.225.77.49:22` still resets).
- **Verified Local Helper SHA-256 (`scripts/ops/bankscart-runcommand-deploy.sh`):** `57980758aed5a4cf2d894fae77ec592e64ce96ecbdb8c886fbdc8c05f2b48924` (`BASH_SYNTAX_OK`).
- **Target Release Provenance (`bc2e259ef40428626ca1799b6c0676624db522df`):**
  - `git archive --format=tar.gz` SHA-256: `5a7eb4cdaaee96a9651da0cfe43af63b54d10e514ea202b71ef5114b37986a7e` (`51,194,052` bytes).

---

## 2. Exact Owner Installation & Sudoers Commands

Once logged into the OCI Serial Console (or verified `opc` SSH):
```bash
sudo install -o root -g root -m 0750 /var/www/bankscart/scripts/ops/bankscart-runcommand-deploy.sh /usr/local/sbin/bankscart-runcommand-deploy
sudo tee /etc/sudoers.d/102-bankscart-runcommand-deploy >/dev/null <<'EOF'
ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy diag
ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy deploy-target
ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy rollback
EOF
sudo chmod 0440 /etc/sudoers.d/102-bankscart-runcommand-deploy
sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy
```

**Final Status:** `PHASE_54_BLOCKED — OWNER CONSOLE SESSION REQUIRED`
