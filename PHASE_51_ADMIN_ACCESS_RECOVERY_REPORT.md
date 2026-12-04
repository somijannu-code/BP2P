# PHASE 51 — ADMINISTRATIVE ACCESS RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Verified Operator Public IP:** `223.181.106.144`

---

## 1. OCI IAM & Run Command Verification (Reused Existing Resources)

No duplicate Dynamic Groups or IAM policies were created, and `crm-server` was not modified:
- **Dynamic Group:** `bankscart-staging-runcommand-dg` (`ALL {instance.id = 'ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a'}`).
- **IAM Policy:** `bankscart-staging-runcommand-policy` (`ACTIVE`, scoped only to `bankscart-staging` compartment).
- **Instance-Agent Plugin:** `Compute Instance Run Command` (`RUNNING`).
- **Read-Only Diagnostic Executed:**
  - `phase51-readonly-diag` (`ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qahp2ugovs4hjsylpulv6apardsryl6bqqatzkukexftfa`): `lifecycle-state: SUCCEEDED`, `delivery-state: ACKED`, `exit-code: 0` (`10:00:00Z`).
  - Confirmed identity: `uid=988(ocarun) gid=990(oracle-cloud-agent) groups=990(oracle-cloud-agent),4(adm)`.
  - Confirmed privilege state: **`SUDO_NOPASSWD=NO`**.

---

## 2. SSH & Privileged Access Status

- **Single SSH Verification Attempt:** `ssh -o ControlMaster=auto ... opc@129.225.77.49` failed with `kex_exchange_identification: read: Connection reset by peer`. No repeated retries were made.
- **Confirmed Host-Side SSH Diagnostic (`phase50-diag-compact`, `SUCCEEDED`, `exit-code: 0`):**
  - `journalctl -u sshd` recorded external brute-force scanners (`62.60.130.148`, `62.60.130.219`, `65.49.1.162`) saturating `sshd` `MaxStartups` and dropping our connection:
    `drop connection #0 from [223.181.106.144]:4361 on [10.0.0.247]:22 past Maxstartups`
    `exited MaxStartups throttling after 00:00:04, 1 connections dropped`
- **Root-Only Files Inaccessible to `ocarun`:** `/etc/sudoers`, `/etc/sudoers.d/`, `/etc/ssh/sshd_config*`, `/var/log/secure`, `fail2ban-client`, and `firewall-cmd` require `root`/`sudo` privileges that `ocarun` does not possess.
- **No Unrestricted Sudo Granted:** Unrestricted passwordless sudo was **not** granted. Instead, prepared a narrowly scoped helper [scripts/ops/bankscart-runcommand-deploy.sh](file:///Users/apple/Downloads/lendenclub-p2p-platform/scripts/ops/bankscart-runcommand-deploy.sh) (`bash -n` verified `SYNTAX_OK`) accepting only `diag`, `unban-ip <IPV4>`, `deploy <40-hex-sha> <tarball>`, and `rollback`, ready for optional owner installation at `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, `0750`) and `visudo -cf` validation.

**Final Acceptance:** `PHASE_51_BLOCKED — OWNER PRIVILEGED ACCESS REQUIRED`
