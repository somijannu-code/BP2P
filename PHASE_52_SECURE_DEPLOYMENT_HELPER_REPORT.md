# PHASE 52 — SECURE DEPLOYMENT HELPER REPORT

**Helper Script:** [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh)  
**Target Install Path (On Staging):** `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, mode `0750`)

---

## 1. Security Review & Hardening Applied (`scripts/ops/bankscart-runcommand-deploy.sh`)

Audited and hardened the dispatcher in Phase 52:
- **Fixed Operations Only:** `diag`, `unban-ip <IPV4>`, `deploy <40-hex-sha> <tarball>`, `deploy-target` (zero arguments; hardcoded `bc2e259ef40428626ca1799b6c0676624db522df` and `/var/www/bankscart-releases/bankscart-bc2e259.tar.gz`), and `rollback` (zero arguments).
- **Strict Input & Path Validation:**
  - `validate_sha` enforces `^[0-9a-f]{40}$`.
  - `validate_ipv4` enforces strict dotted-quad `0..255` octets.
  - `cmd_deploy` removed world-writable `/tmp/*` acceptance, validates filename `^[a-zA-Z0-9._-]+\.(tar\.gz|tgz)$`, canonicalizes with `realpath -e`, and allows archives **only** inside `/var/www/bankscart-releases/` or `/var/backups/bankscart-predeploy/`.
  - Rejects unexpected arguments on `diag`, `deploy-target`, and `rollback`; zero `eval`; never reads or prints `/etc/bankscart/bankscart.env`.
  - Verifies `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz` SHA-256 (`6525cbcb4f192753fc1e0f3adc5d7e4705a9db5dc85cd3dd09d0c0c9e0e7c8cd`) and `tar -tzf` before deployment or rollback, and preserves `lendenclub_p2p.db` and `/etc/bankscart/bankscart.env`.

---

## 2. Local Validation & Wildcard-Free Sudoers Policy

- **Syntax & Negative Argument Rejection Tests (Local):**
  - `bash -n scripts/ops/bankscart-runcommand-deploy.sh` -> `BASH_SYNTAX_OK`
  - Rejected `diag;id`, `diag extra`, `unban-ip 1.2.3.999`, `deploy not-a-sha ...`, `/tmp/evil.tar.gz`, and `/var/www/bankscart-releases/../etc/passwd`.
- **Wildcard-Free Sudoers Policy (`/etc/sudoers.d/102-bankscart-runcommand-deploy`):**
  ```text
  ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy diag
  ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy deploy-target
  ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy rollback
  ```
  Validate on staging before enabling: `sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy`.
- **Host Installation Status:** Pending owner Serial Console access (`SUDO_NOPASSWD=NO` on `ocarun`).

**Final Acceptance:** `PHASE_52_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
