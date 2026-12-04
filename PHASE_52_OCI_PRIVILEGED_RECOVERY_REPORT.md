# PHASE 52 — OCI PRIVILEGED RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. Privileged Access & Console Connection Status

- **OCI Run Command (`ocarun`):** Active and preserved (`bankscart-staging-runcommand-dg`, `bankscart-staging-runcommand-policy`, `Compute Instance Run Command` `RUNNING`). However, `ocarun` has `SUDO_NOPASSWD=NO`.
- **OCI Instance Console Connections:** `oci compute instance-console-connection list` returned `0` active console connections on `bankscart-staging-app-01`.
- **Privileged SSH Session:** Unavailable (`opc@129.225.77.49:22` resets at `kex_exchange_identification`).
- **`crm-server` Isolation:** Untouched in the root tenancy compartment.

---

## 2. Owner OCI Serial Console Recovery Procedure

1. Open **OCI Console (`ap-hyderabad-1`) -> Compute -> Instances -> `bankscart-staging-app-01` -> Console Connections -> Launch Cloud Shell / Serial Console**.
2. Inspect root-only SSH, `fail2ban`, and `firewalld` state before making any change:
   ```bash
   sudo cat /etc/ssh/sshd_config
   sudo ls -la /etc/ssh/sshd_config.d/
   sudo sshd -T | grep -iE "maxstartups|maxsessions|maxauthtries|persource|allowusers|port "
   sudo tail -n 60 /var/log/secure
   sudo journalctl -u sshd -n 60 --no-pager
   sudo fail2ban-client status 2>/dev/null || true
   sudo fail2ban-client status sshd 2>/dev/null || true
   sudo firewall-cmd --list-all
   ```

**Final Acceptance:** `PHASE_52_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
