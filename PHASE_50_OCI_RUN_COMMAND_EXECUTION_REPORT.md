# PHASE 50 — OCI RUN COMMAND EXECUTION REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**Staging Instance:** `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`, `129.225.77.49`)  
**Compartment:** `bankscart-staging` (`ocid1.compartment.oc1..aaaaaaaaw4xl4fubqru263exr65fodj6mavtc2pxemexyqjoqama6sjpftba`)  
**Financial Environment:** `sandbox` (all `LIVE_*_ENABLED=false`)

---

## 1. OCI IAM & Agent Authorization Verification

Verified existing Phase 49 OCI resources without creating duplicates or broadening permissions:
- **Dynamic Group:** `bankscart-staging-runcommand-dg` (`ocid1.dynamicgroup.oc1..aaaaaaaadavdtblsnqyrszjw2zj3bxz4cr3spz6ssg57y6owdcj4nb7zk65q`), created `2026-12-04T09:14:12.180Z`, matching rule:
  `ALL {instance.id = 'ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a'}`
- **IAM Policy:** `bankscart-staging-runcommand-policy` (`ocid1.policy.oc1..aaaaaaaaviqq3yn7getoidfdq6mssoeo2lny74amh55gmszldrosycanwmaa`), `ACTIVE`, created `2026-12-04T09:14:13.167Z`, scoped strictly to compartment `bankscart-staging`:
  `Allow dynamic-group 'Default'/'bankscart-staging-runcommand-dg' to use instance-agent-command-execution-family in compartment bankscart-staging`
- **Plugin State:** `Compute Instance Run Command` is `RUNNING` (`oracle-cloud-agent` polls roughly every ~2–3 minutes). `crm-server` in the root tenancy compartment was not modified.

---

## 2. Executed OCI Run Commands & Lifecycle States

| Command Name | Command ID | Lifecycle / Delivery | Exit Code | Key Verified Output |
| :--- | :--- | :--- | :--- | :--- |
| `phase49-ping` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qalmzka4q3ra3hw5kibpopn3eitjvcwkwn4agzj3pklsia` | `SUCCEEDED` / `ACKED` (`09:19:33Z`) | `0` | `RUNCMD_OK`, `uid=988(ocarun) gid=990(oracle-cloud-agent) groups=990(oracle-cloud-agent),4(adm)` |
| `phase49-readonly-diag` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qaki7nrnh3amox52vckipqppwatcqpwlvpniz5oqybz2sa` | `SUCCEEDED` / `ACKED` (`09:19:34Z`) | `0` | Kernel `6.12.0-208.112.5.2.el9uek.x86_64`, Mem `498M` (`223M` avail), Swap `2545M` (`2150M` free), Root disk `34%` used (`20G` free), `sshd.service` `active (running)` |
| `phase50-diag-ssh` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qaibd57c4h7udowbfvklqjdpmgrmhplsp4noofb7sq4yzq` | `SUCCEEDED` / `ACKED` (`09:44Z`) | `0` | `HOST=bankscart-staging-vnic`, `OS="Oracle Linux Server 9.8"`, `DATE_U=Fri Dec 4 09:39:44 AM UTC 2026`, `sshd` `active`, **`SUDO_NOPASSWD=NO`** (`sudo: a password is required`) |
| `phase50-diag-app` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qan5efcjuhy2dvv7djtkmw2nvschf3goswabwpd73jzkwq` | `SUCCEEDED` / `ACKED` (`09:44Z`) | `0` | `NODE=v22.23.5`, `NPM=10.9.9`, **`DEPLOYED_SHA=b05ee6b3e171074d7747dbd0460c0c252f0db17e`**, `node_modules/{pg,ioredis,zod}` **missing**, `nginx` `active`, `bankscart.service` `active (running)` (`Main PID: 107707`, `next-server v16.5.0` PID `107719`) |
| `phase50-diag-ssh2` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qaye5cu3hkqcyxaja22crebenmqw4lv3h7g6bo56cwyrzq` | `SUCCEEDED` / `ACKED` (`09:44:09Z`) | `0` | `/etc/ssh/sshd_config*` and `/var/log/secure` permission-denied to `ocarun`; `journalctl -u sshd` active (`sshd-session` preauth logs present) |
| `phase50-diag-app2` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qakjhqqlffcjssyunel27pjocbv3bd7ll7zexfjap6zjkq` | `SUCCEEDED` / `ACKED` (`09:44:28Z`) | `0` | `journalctl -u bankscart.service` shows `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'pg' imported from /var/www/bankscart/.next/server/app/api/v1/underwriting/review/route.js` |
| `phase50-diag-backup-ssh3` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qa6qae7v2sdcaavmdjjmyctyathfbjy5alylo2dnnbdyfq` | `FAILED` / `ACKED` (`09:47:20Z`) | `2` | Listed `/var/backups/bankscart-predeploy/` (`pre-phase46-3e9f608.tar.gz` `235M`, `Dec 3 12:47`, `root:root`; `.env.bak` files `bankscart:bankscart` `0600`); exit `2` from `/etc/sudoers.d/` permission check |
| `phase50-diag-compact` | `ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qadbrvjuvptekekjnn2vqh7v3pbo4pq5eghsgjlkc4byta` | `ACCEPTED` / `VISIBLE` (`09:48:07Z`) | — | Queued at report close |

---

## 3. Operational Conclusion

OCI Compute Instance Run Command **now works reliably** for unprivileged diagnostics (`ocarun`). However, **`SUDO_NOPASSWD=NO`** prevents `ocarun` from inspecting root-owned `/etc/ssh/sshd_config` / `/var/log/secure`, unbanning SSH clients, writing to `/var/www/bankscart`, or restarting `bankscart.service`.

**Final Status:** `PHASE_50_PARTIALLY_COMPLETED — RUN COMMAND WORKS, DEPLOYMENT PENDING`
