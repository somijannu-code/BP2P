# PHASE 54 — OCI RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**OCI Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Re-Confirmed Operator Public IP:** `223.181.106.144` (`2026-12-04T10:23Z`)  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. Privileged Access & Console Inspection Results

1. **OCI Instance Console Connection Detected:**
   - `ocid1.instanceconsoleconnection.oc1.ap-hyderabad-1.anuhsljry3sqn4qcnajx2kjic4t5cfng7gtx3ovw7uenkcyfyz6cxkgriejq` (`lifecycle-state: ACTIVE`, created `2026-12-04T10:21:10.984Z`).
   - Registered SSH key fingerprint: `SHA256:G1tjHkSp8F9iq8N6YoeYpPUsSnnLGF1n43qvlnvwd4A` (OCI Cloud Shell browser key; local `~/.ssh/id_ed25519.pub` is `SHA256:PPQ3YPHUTFaRA6O2N+xdhsa01dZF2aolov6DyVkNoQ0`, so this local environment cannot attach to the browser Cloud Shell session).
2. **Single SSH Verification Attempt:**
   - `ssh -o ControlMaster=auto ... opc@129.225.77.49` returned `Connection closed by 129.225.77.49 port 22`. No repeated retries were made.
3. **OCI Run Command Host Inspection (`phase54-check-state`, `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qapmbettl3pvmahpdnqy2hbycibtgtstsv4pxts5nr6kbq`, `SUCCEEDED`, `exit-code: 0` at `10:27:40Z`):**
   - `WHO=` (no user logged in on OS console yet).
   - `root 113911 ttyS0 Ss+ agetty` (`ttyS0` is still at the `login:` prompt).
   - `SUDO_NOPASSWD=NO`.
   - `/usr/local/sbin/bankscart-runcommand-deploy`: `No such file or directory`.
   - `20+` simultaneous `sshd-session` preauth processes observed (`113929`–`113949+`), confirming active external SSH scanner saturation of `MaxStartups`.
4. **Isolation Preserved:** `crm-server` and `subnet-crm-server` were not modified; OCI Run Command remains active.

---

## 2. Exact Owner Commands Inside OCI Serial Console (`ttyS0`)

Log in to the open Cloud Shell Serial Console on `bankscart-staging-app-01` (press `Enter` to view `login:`, log in with owner OS credentials, or use OCI Console **Reboot** -> GRUB `rd.break` only if no `opc`/`root` local password is set), then run:

```bash
# 1. Inspect host SSH, firewalld, and fail2ban
sudo sshd -T | grep -iE "maxstartups|maxsessions|maxauthtries|persource|allowusers|port "
sudo tail -n 40 /var/log/secure
sudo fail2ban-client status sshd 2>/dev/null || true
sudo firewall-cmd --list-all

# 2. Stop external port-22 scanner saturation strictly on bankscart-staging-app-01 (CRM untouched)
sudo firewall-cmd --permanent --remove-service=ssh
sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="223.181.106.144/32" port port="22" protocol="tcp" accept'
sudo firewall-cmd --reload
sudo firewall-cmd --list-all

# 3. Validate SSH config and test opc SSH from 223.181.106.144 before closing Serial Console
sudo sshd -t && sudo systemctl reload sshd
```

Once `opc@129.225.77.49:22` accepts SSH from `223.181.106.144`, Phase 54 automated deployment can transfer the verified Phase 53 helper, check its SHA-256 (`57980758aed5a4cf2d894fae77ec592e64ce96ecbdb8c886fbdc8c05f2b48924`), install `/usr/local/sbin/bankscart-runcommand-deploy` (`0750`, `root:root`), validate `sudoers` with `visudo -cf`, back up, deploy `bc2e259ef40428626ca1799b6c0676624db522df`, and verify `HTTP 200 READY`.

**Final Status:** `PHASE_54_BLOCKED — OWNER CONSOLE SESSION REQUIRED`
