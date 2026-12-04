# PHASE 53 — DEPLOYMENT HELPER SECURITY VALIDATION

**Script Reviewed:** [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh)  
**Target Install Path:** `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, mode `0750`)  
**Target Sudoers File:** `/etc/sudoers.d/102-bankscart-runcommand-deploy`

---

## 1. Security Review Checklist (Section 2.A, 2.B, 2.C)

- **A. Target Release Artifact Provenance & Safety:**
  - Enforces root ownership (`uid=0`) and non-group/world-writable mode on both the release tarball and its sidecar `.sha256` file.
  - Verifies `sha256sum -c` against the `.sha256` manifest and checks `gzip -dc "$tarball" | git get-tar-commit-id` matches `bc2e259ef40428626ca1799b6c0676624db522df` (verified locally: `bc2e259ef40428626ca1799b6c0676624db522df`, `git archive` size `51,194,052` bytes, SHA-256 `5a7eb4cdaaee96a9651da0cfe43af63b54d10e514ea202b71ef5114b37986a7e`).
  - Inspects `tar -tvzf` to reject any non-regular-file/non-directory entry (symlinks, hardlinks, devices, FIFOs), absolute paths, `..` traversal, or protected paths (`etc/`, `systemd/`, `.env*`, `lendenclub_p2p.db`).
- **B. Rollback Operation Safety:**
  - `cmd_rollback` checks `ROLLBACK_SHA256` (`6525cbcb4f192753fc1e0f3adc5d7e4705a9db5dc85cd3dd09d0c0c9e0e7c8cd`), archive ownership/mode, path traversal safety, and `tar -tzf` integrity, then extracts application files while preserving `/etc/bankscart/bankscart.env`, `lendenclub_p2p.db`, Nginx, and systemd units.
- **C. Dispatcher & Sudoers Safety:**
  - Fixed operations only; zero `eval`; rejects unexpected arguments (`diag`, `deploy-target`, `rollback` all require `0` extra args); never prints `/etc/bankscart/bankscart.env`.
  - Approved wildcard-free sudoers rules (excluding `unban-ip`):
    ```text
    ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy diag
    ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy deploy-target
    ocarun ALL=(root) NOPASSWD: /usr/local/sbin/bankscart-runcommand-deploy rollback
    ```
  - Validate on staging with `sudo visudo -cf /etc/sudoers.d/102-bankscart-runcommand-deploy`.

---

## 2. Local Validation Results

- `bash -n scripts/ops/bankscart-runcommand-deploy.sh`: **PASS** (`BASH_SYNTAX_OK`)
- Negative argument rejection tests: rejected `diag;id`, `diag extra`, `deploy-target extra`, `rollback extra`, `badsha`, and `/tmp/a.tar.gz`.
- `git archive --format=tar.gz bc2e259ef40428626ca1799b6c0676624db522df | gzip -dc | git get-tar-commit-id`: returned `bc2e259ef40428626ca1799b6c0676624db522df`.
- **Host Installation Status:** Pending owner Serial Console access.

**Final Acceptance:** `PHASE_53_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
