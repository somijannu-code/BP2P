# PHASE 54 — DEPLOYMENT HELPER INSTALLATION REPORT

**Helper Source:** [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh) (commit `30230bd`)  
**Verified Local Helper SHA-256:** `57980758aed5a4cf2d894fae77ec592e64ce96ecbdb8c886fbdc8c05f2b48924`  
**Target Install Path:** `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, mode `0750`)  
**Target Sudoers File:** `/etc/sudoers.d/102-bankscart-runcommand-deploy`

---

## 1. Host Verification & Installation Status

- **Host Check (`phase54-check-state`, `SUCCEEDED`, `exit-code: 0`):**
  - `/usr/local/sbin/bankscart-runcommand-deploy`: `No such file or directory`.
  - `SUDO_NOPASSWD=NO`.
- **Installed on `bankscart-staging-app-01`?** **NO** (owner has opened the OCI Console Connection `anuhsljry3sqn4qcnajx2kjic4t5cfng7gtx3ovw7uenkcyfyz6cxkgriejq`, but `ttyS0` is still at `agetty` `WHO=`, and local SSH is still blocked until `firewalld` restricts port 22).
- **Local Syntax Verification (`bash -n`):** `BASH_SYNTAX_OK`.
- **Target Release Provenance (`bc2e259ef40428626ca1799b6c0676624db522df`):**
  - `git archive --format=tar.gz` SHA-256: `5a7eb4cdaaee96a9651da0cfe43af63b54d10e514ea202b71ef5114b37986a7e` (`51,194,052` bytes).

---

## 2. Exact Transfer, Verification & Installation Sequence (After `opc` SSH Is Unblocked)

```bash
# Transfer from verified local source -> verify SHA-256 -> install root:root 0750
scp scripts/ops/bankscart-runcommand-deploy.sh opc@129.225.77.49:/tmp/bankscart-runcommand-deploy.stage
ssh opc@129.225.77.49 "echo '57980758aed5a4cf2d894fae77ec592e64ce96ecbdb8c886fbdc8c05f2b48924  /tmp/bankscart-runcommand-deploy.stage' | sha256sum -c && sudo install -o root -g root -m 0750 /tmp/bankscart-runcommand-deploy.stage /usr/local/sbin/bankscart-runcommand-deploy && rm -f /tmp/bankscart-runcommand-deploy.stage"
```

Install restricted sudoers (fixed operations `diag`, `deploy-target`, `rollback` only) and validate with `sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy`.

**Final Status:** `PHASE_54_BLOCKED — OWNER CONSOLE SESSION REQUIRED`
