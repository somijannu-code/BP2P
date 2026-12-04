# PHASE 51 — BACKUP AND ROLLBACK EVIDENCE

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**Staging VM:** `bankscart-staging-app-01` (`129.225.77.49`)

---

## 1. Verified Rollback Archive on Staging (`phase50-diag-compact` & `phase51-readonly-diag`)

- **Archive Path:** `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz`
- **Existence & Permissions:** `-rw-r--r--. 1 root root 246204625 Dec  4 07:14` (`235M` / `246,204,625` bytes)
- **SHA-256 Checksum:** `6525cbcb4f192753fc1e0f3adc5d7e4705a9db5dc85cd3dd09d0c0c9e0e7c8cd`
- **Archive Integrity (`tar -tzf ... >/dev/null`):** `ARCHIVE_OK` (exit code `0`).

---

## 2. Database & Protected File Integrity

- **Remote `/var/www/bankscart/lendenclub_p2p.db` SHA-256 (`phase50-diag-compact`):** `89a2318c76452be80e1d743f163f3dd96623b2b05604aa06985c6b5501238362` (unmodified).
- **Local `lendenclub_p2p.db` SHA-256:** `bbf34ee242919bd16c937ea74847eedea7e2329580d5ff5f052941a338f966b5` (unmodified).
- **Protected Remote Files Untouched:** `/etc/bankscart/bankscart.env`, Nginx configs, systemd unit, and `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz`.
- **Fresh Pre-Deploy Backup & Deployment/Rollback:** Pending owner privileged access (`SUDO_NOPASSWD=NO` on `ocarun`).

**Final Acceptance:** `PHASE_51_BLOCKED — OWNER PRIVILEGED ACCESS REQUIRED`
