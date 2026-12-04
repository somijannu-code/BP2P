# PHASE 54 — OCI RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Verified Owner/Admin Public IP:** `223.181.106.144`  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. Recovery & SSH Hardening Outcome

1. **Owner-Assisted Recovery:** Owner opened OCI Serial Console (`2026-12-04T10:21:10Z`), added a `firewalld` rich rule allowing TCP/22 from `223.181.106.144/32`, staged `/tmp/bankscart-runcommand-deploy.sh`, and confirmed `opc` ED25519 SSH (`NOPASSWD: ALL`).
2. **Stage A Verification (`2026-12-04T11:23:11Z`):**
   - `opc@129.225.77.49` connected via `~/.ssh/id_ed25519`, `SUDO_OK`.
   - `DEPLOYED_SHA` before deploy: `b05ee6b3e171074d7747dbd0460c0c252f0db17e`.
3. **Stage E Host Firewall Hardening (`2026-12-04T14:11:36Z`):**
   - Verified second independent SSH connection (`SECOND_SSH_BEFORE_OK`) before modifying `firewalld`.
   - Removed broad `ssh` service (`0.0.0.0/0`) from `firewalld` `public` zone:
     `sudo firewall-cmd --permanent --remove-service=ssh && sudo firewall-cmd --reload`
   - Verified `firewall-cmd --list-all`: `services: dhcpv6-client http https`, `rich rules: rule family="ipv4" source address="223.181.106.144/32" port port="22" protocol="tcp" accept`.
   - Verified fresh SSH connection after reload (`FRESH_SSH_AFTER_HARDENING_OK`).
4. **Isolation Preserved:** `crm-server`, `subnet-crm-server` security lists, and OCI Run Command (`bankscart-staging-runcommand-dg`, `bankscart-staging-runcommand-policy`) were not altered.

**Final Status:** `PHASE_54_STAGING_DEPLOYED_AND_VERIFIED`
