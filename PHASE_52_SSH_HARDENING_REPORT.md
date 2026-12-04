# PHASE 52 — SSH HARDENING REPORT

**Target Host:** `bankscart-staging-app-01` (`129.225.77.49`, `Oracle Linux Server 9.8`)  
**Verified Owner/Admin Public IP:** `223.181.106.144`

---

## 1. Evidence-Based SSH Findings

- **Observed Scanner Saturation (`phase50-diag-compact`):** `journalctl -u sshd` confirmed external brute-force connections from `62.60.130.148`, `62.60.130.219`, and `65.49.1.162` saturating `sshd` `MaxStartups` and causing drops of verified admin traffic:
  `drop connection #0 from [223.181.106.144]:4361 on [10.0.0.247]:22 past Maxstartups`
  `exited MaxStartups throttling after 00:00:04, 1 connections dropped`
- **OCI Network Layer Finding:** `bankscart-staging-vnic` shares `subnet-crm-server` (`10.0.0.0/24`), whose security list permits TCP `22` from `0.0.0.0/0` (`nsg-ids: []`). Modifying `subnet-crm-server` would affect `crm-server` and is therefore prohibited.
- **Unverified Root Files:** `/etc/ssh/sshd_config*`, `/var/log/secure`, `fail2ban-client`, and `firewall-cmd` could not be inspected by non-privileged `ocarun`.

---

## 2. Scoped Hardening Plan (For Owner Serial Console Execution)

Do **not** disable authentication, throttling, or `fail2ban` globally, and do **not** modify `crm-server`.

1. **Restrict Host Firewall Port 22 (`firewalld`):** Remove unrestricted `ssh` from `public` if present and add a rich rule allowing TCP `22` strictly from `223.181.106.144/32` (preserving OCI Run Command as the independent fallback admin channel).
2. **Scoped `sshd` Exemption / Throttling:** After inspecting `sshd -T`, if `PerSourcePenalties` or `MaxStartups` is active, apply only a minimal drop-in (`/etc/ssh/sshd_config.d/99-bankscart-admin-exempt.conf`) with `PerSourcePenaltyExemptList 223.181.106.144/32`, validate with `sudo sshd -t`, and reload via `sudo systemctl reload sshd`.
3. **Verify:** Confirm `ssh opc@129.225.77.49` succeeds from `223.181.106.144`.

**Final Acceptance:** `PHASE_52_BLOCKED — OWNER SERIAL CONSOLE ACCESS REQUIRED`
