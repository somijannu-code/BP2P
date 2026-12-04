# PHASE 54 — OCI RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Re-Confirmed Operator Public IP:** `223.181.106.144` (`2026-12-04T10:13:18Z`)  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. Owner Serial Console & Privileged Session Check

- **OCI Console Connections (`oci compute instance-console-connection list`):** `1` `ACTIVE` Cloud Shell Serial Console connection exists (`ocid1.instanceconsoleconnection.oc1.ap-hyderabad-1.anuhsljry3sqn4qcnajx2kjic4t5cfng7gtx3ovw7uenkcyfyz6cxkgriejq`, created `2026-12-04T10:21:10.984Z`, key fingerprint `SHA256:G1tjHkSp8F9iq8N6YoeYpPUsSnnLGF1n43qvlnvwd4A`). That temporary key resides in the owner's browser OCI Cloud Shell, not in the local Mac `~/.ssh/` (`SHA256:PPQ3YPHUTFaRA6O2N+xdhsa01dZF2aolov6DyVkNoQ0`).
- **Privileged Session Status:** Local agent cannot type into the owner's browser Cloud Shell Serial Console, `SUDO_NOPASSWD=NO` on `ocarun`, and `opc@129.225.77.49:22` still resets at `kex_exchange_identification` (`Connection reset by peer`).
- **Authentication & Isolation Compliance:** No authentication bypass or repeated SSH retries were attempted; `crm-server` and `subnet-crm-server` were not modified; OCI Run Command (`bankscart-staging-runcommand-dg`, `bankscart-staging-runcommand-policy`) was preserved.

---

## 2. Exact Owner OCI Console Instructions

1. Open **OCI Console (`ap-hyderabad-1`) -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell connection** (Serial Console).
2. Inspect host SSH, `firewalld`, and `fail2ban` state before making changes:
   ```bash
   sudo cat /etc/ssh/sshd_config
   sudo sshd -T | grep -iE "maxstartups|maxsessions|maxauthtries|persource|allowusers|port "
   sudo tail -n 60 /var/log/secure
   sudo fail2ban-client status sshd 2>/dev/null || true
   sudo firewall-cmd --list-all
   ```
3. Re-confirm your current public IP (`curl -s https://checkip.amazonaws.com`), restrict host `firewalld` port `22` to your verified IP only (never modifying `subnet-crm-server`), validate any `sshd` change with `sudo sshd -t`, reload via `sudo systemctl reload sshd`, and verify a fresh `opc` SSH login before closing the Serial Console.

**Final Status:** `PHASE_54_BLOCKED — OWNER CONSOLE SESSION REQUIRED`
