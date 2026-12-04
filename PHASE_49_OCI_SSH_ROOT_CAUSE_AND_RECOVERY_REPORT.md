# PHASE 49 — OCI SSH ROOT CAUSE AND RECOVERY REPORT

**Repository:** `/Users/apple/Downloads/lendenclub-p2p-platform`  
**Branch:** `phase-21-admin-operations-compliance-portal`  
**HEAD at Phase 49 Start:** `62a1363bd10ca4e9a33484356e2b06da447c534e`  
**Staging Instance:** `bankscart-staging-app-01` (`129.225.77.49`, `Oracle-Linux-9.8-2026.11.20-0`, shape `VM.Standard.E2.1.Micro`)  
**OCI Compartment:** `bankscart-staging` (`ocid1.compartment.oc1..aaaaaaaaw4xl4fubqru263exr65fodj6mavtc2pxemexyqjoqama6sjpftba`), region `ap-hyderabad-1`

---

## 1. Authorized Administrative Access & OCI Control-Plane Findings

Per Phase 49 instructions, repeated SSH attempts to `129.225.77.49:22` were **not** made. Instead, local OCI CLI (`/Users/apple/.local/bin/oci`, tenancy `gauravkumar95`) was used to inspect the staging instance, network configuration, and console/agent recovery channels without modifying `crm-server`.

1. **Instance & Monitoring State:**
   - `bankscart-staging-app-01` (`ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a`) is `RUNNING` (created `2026-12-02T09:39:19.119Z`).
   - OCI Monitoring (`oci_computeagent`) confirmed the guest OS and agent telemetry are healthy as of `2026-12-04T09:15:00Z` (`CpuUtilization` ~`0.28%`, `MemoryUtilization` ~`54.73%`).
   - `crm-server` resides separately in the root tenancy compartment (`gauravkumar95`) and was left completely untouched.

2. **OCI VCN / Subnet / NSG Inspection:**
   - Primary VNIC (`bankscart-staging-vnic`, `10.0.0.247` / public `129.225.77.49`) is attached to subnet `subnet-crm-server` (`10.0.0.0/24`) with `nsg-ids: []`.
   - Note: An unattached NSG (`bankscart-staging-app-nsg`) in `bankscart-staging` has a rule labeled `"SSH access from my Mac"` with source `129.225.77.49/32` (the VM's own public IP rather than the operator's current public IP `223.181.106.144/32`), though `nsg-ids` on the VNIC is empty.
   - The subnet security list (`ocid1.securitylist.oc1.ap-hyderabad-1.aaaaaaaaqhpqx2b6ihxj63qby2mmr7khfonj5r5atkiii47igfqf25ft37mq`) allows TCP `22`, `80`, and `443` from `0.0.0.0/0`. Thus port 22 ingress is **not** blocked at the OCI VCN layer; TCP connections reach the OS before closing (`Connection closed by 129.225.77.49 port 22`), pointing to host-side `sshd` (`PerSourcePenalties` / `fail2ban` / `firewalld`).

3. **OCI Instance Console Connection & Bastion Availability:**
   - `oci compute instance-console-connection list` returned `0` console connections on `bankscart-staging-app-01` and in the tenancy.
   - OCI Bastion plugin on the VM is `STOPPED` (and Bastion connects over port 22 SSH, which would still hit OS-level `sshd` rejection).
   - Opening a non-reboot Serial Console session without an OS password for `opc` / `root` cannot authenticate to `ttyS0` `agetty` without owner-authorized single-user reboot or owner Console intervention.

4. **OCI Compute Instance Run Command (`instance-agent`) Diagnosis & Remediation Attempt:**
   - `Compute Instance Run Command` plugin is `RUNNING` on `bankscart-staging-app-01`, and Oracle Cloud Agent monitoring metrics are actively reporting.
   - However, two prior Run Commands from `2026-12-03` (`bankscart-ssh-readonly-diag`, `bankscart-check-persource`) and Phase 49 read-only diagnostic commands (`phase49-readonly-diag`, `phase49-ping`) remained in `lifecycle-state: ACCEPTED` (`delivery-state: VISIBLE`).
   - Inspection of OCI IAM (`oci iam dynamic-group list`, `oci identity-domains dynamic-resource-groups list`, `oci iam policy list`) showed **zero** Dynamic Resource Groups and **no** IAM policy granting `instance-agent-command-execution-family` to the instance.
   - **Additive OCI IAM Setup Applied:** Created instance-scoped Dynamic Resource Group `bankscart-staging-runcommand-dg` in Identity Domain `Default` matching `ALL {instance.id = 'ocid1.instance.oc1.ap-hyderabad-1.anuhsljry3sqn4qcl6gsb4sgs5f6yskggma3wpljt6xfkonvhgtsvdessl7a'}` (`ocid1.dynamicgroup.oc1..aaaaaaaadavdtblsnqyrszjw2zj3bxz4cr3spz6ssg57y6owdcj4nb7zk65q`) and additive IAM policy `bankscart-staging-runcommand-policy` (`Allow dynamic-group 'Default'/'bankscart-staging-runcommand-dg' to use instance-agent-command-execution-family in compartment bankscart-staging`).
   - **Propagation Status:** As of `2026-12-04T09:18Z` (~4 minutes post-creation), queued commands (`phase49-readonly-diag` and `phase49-ping`) remain `ACCEPTED` (`VISIBLE`) within OCI's up-to-30-minute dynamic group token propagation window (or until `oracle-cloud-agent` refreshes/restarts on the host).

---

## 2. Observed SSH Root Cause & Exact Next Recovery Path

- **Confirmed OCI Layer Status:** OCI security list ingress on TCP `22` is open (`0.0.0.0/0`). Port `22` closure happens inside `Oracle-Linux-9.8` on `bankscart-staging-app-01` (consistent with `sshd` `PerSourcePenalties` / `fail2ban` triggered by earlier Phase 46 disconnects). Exact `/var/log/secure` and `sshd` state could not yet be read directly because Run Command propagation has not completed and no interactive OCI Serial Console session is active.
- **No Global Security Bypass Performed:** No firewall rules or SSH protections were disabled globally. No `crm-server` resources were modified.

**Status:** `PHASE_49_BLOCKED — OWNER OCI CONSOLE ACCESS REQUIRED`
