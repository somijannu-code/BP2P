# PHASE 53 — SSH HOST HARDENING REPORT

**Target Host:** `bankscart-staging-app-01` (`129.225.77.49`, `Oracle Linux Server 9.8`)  
**Verified Current Operator Public IP:** `223.181.106.144` (`https://checkip.amazonaws.com` at `2026-12-04T10:07:55Z`)

---

## 1. CRM & Shared Subnet Isolation Confirmation

- `bankscart-staging-vnic` shares `subnet-crm-server` (`10.0.0.0/24`) with `crm-server`.
- **Confirmed:** Zero changes were made to `subnet-crm-server` security lists, `crm-server`, or shared OCI network resources.

---

## 2. Host-Level SSH Status & Planned Hardening

- **Observed Saturation (`phase50-diag-compact`):** External scanners (`62.60.130.*`, `65.49.1.162`) saturated `MaxStartups` (`drop connection #0 from [223.181.106.144]:4361 on [10.0.0.247]:22 past Maxstartups`).
- **Host Files Pending Root Inspection:** `/etc/ssh/sshd_config`, `/etc/ssh/sshd_config.d/`, `sshd -T`, `/var/log/secure`, `fail2ban`, and `firewall-cmd --list-all` remain unread due to `SUDO_NOPASSWD=NO` on `ocarun`.
- **Owner Serial Console Procedure:**
  1. Confirm operator IP (`223.181.106.144`) before applying firewalld restriction on port `22`.
  2. Inspect `sshd -T`, `fail2ban-client status sshd`, and `firewall-cmd --list-all`.
  3. Restrict host `firewalld` port `22` to `223.181.106.144/32` (preserving OCI Run Command as fallback), validate any `sshd` change with `sudo sshd -t`, reload with `sudo systemctl reload sshd`, and test a fresh `opc` SSH login before closing Serial Console.

**Final Acceptance:** `PHASE_53_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
