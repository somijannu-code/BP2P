# PHASE 50 — SSH RECOVERY REPORT

**Target Host:** `bankscart-staging-app-01` (`129.225.77.49`, `Oracle Linux Server 9.8`)  
**Verified Operator Public IP:** `223.181.106.144`

---

## 1. Host & Network Diagnostics

- **OCI Layer:** Subnet security list (`subnet-crm-server`) permits TCP `22` from `0.0.0.0/0` (`nsg-ids: []`).
- **Host `sshd` State:** `sshd.service` is `active (running)` since `2026-12-03T06:22:35Z` (`phase49-readonly-diag`). `journalctl -u sshd` shows live `sshd-session` preauth events.
- **Single SSH Verification Attempt:**
  `ssh -o BatchMode=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=no opc@129.225.77.49`
  returned:
  `kex_exchange_identification: read: Connection reset by peer`
  `Connection reset by 129.225.77.49 port 22`
  No further SSH retries were performed.
- **Privilege Constraint on `ocarun`:**
  `phase50-diag-ssh` confirmed `SUDO_NOPASSWD=NO` (`sudo: a password is required`). `ocarun` cannot read `/etc/ssh/sshd_config`, `/etc/ssh/sshd_config.d/`, or `/var/log/secure`, and cannot run `fail2ban-client`, `firewall-cmd`, or `sshd -T`.

---

## 2. Root Cause & Recovery Status

- **Observed Cause:** Host-side `sshd` / `fail2ban` / `PerSourcePenalties` on `129.225.77.49` continues to reset TCP port 22 connections from `223.181.106.144` prior to SSH banner exchange.
- **SSH Recovered Automatically?** **NO** — `ocarun` lacks root/sudo authorization to clear the verified IP ban or add a scoped `PerSourcePenaltyExemptList` entry.
- **Security Controls Preserved:** No global SSH protections were weakened, and `crm-server` was not modified.

**Final Status:** `PHASE_50_PARTIALLY_COMPLETED — RUN COMMAND WORKS, DEPLOYMENT PENDING`
