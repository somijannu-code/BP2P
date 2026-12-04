# PHASE 53 — SERIAL CONSOLE RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. Recovery Channel Status

- **OCI Console Connections (`oci compute instance-console-connection list`):** `0` active console connections on `bankscart-staging-app-01`.
- **OCI Run Command (`ocarun`):** Operational for unprivileged diagnostics (`SUDO_NOPASSWD=NO`).
- **Privileged SSH Session:** Unavailable (`opc@129.225.77.49:22` resets at `kex_exchange_identification` during external `MaxStartups` saturation).
- **CRM & Shared Subnet Isolation:** `crm-server` and `subnet-crm-server` security lists were not touched.
- **No Credentials Requested:** No root passwords or private keys were requested or pasted.

---

## 2. Owner Serial Console Action Required

Open **OCI Console (`ap-hyderabad-1`) -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell / Serial Console** to:
1. Inspect `/etc/ssh/sshd_config*`, `/var/log/secure`, `sshd -T`, `fail2ban-client`, and `firewall-cmd --list-all`.
2. Harden host SSH (restricting port 22 to verified IP `223.181.106.144` after owner confirmation, preserving OCI Run Command fallback) and test `opc` SSH before exiting.
3. Install `/usr/local/sbin/bankscart-runcommand-deploy` (`root:root`, `0750`) and `/etc/sudoers.d/102-bankscart-runcommand-deploy` (`visudo -cf`), then deploy `bc2e259ef40428626ca1799b6c0676624db522df`.

**Final Acceptance:** `PHASE_53_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
