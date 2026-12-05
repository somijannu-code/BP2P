# PHASE 56.3 — STAGING ACCESS REVIEW

**Status:** `PASS` (Loopback Health & RBAC) / `OWNER_INPUT_REQUIRED` (Nginx & Firewalld IP Allowlist Update)  
**OCI Run Command:** `phase56-3-staging-review` (`ocid1.instanceagentcommand.oc1.ap-hyderabad-1.amaaaaaay3sqn4qajcrpindqomnggvog7lwrddgzzqdeulm5aslhdslqsxga`, `SUCCEEDED`, `exit-code: 0`, `2026-12-05T05:44:23Z`)

---

## 1. Verified Staging Configuration (`129.225.77.49`)

- **Loopback Endpoints (`127.0.0.1:3000`):**
  - `/api/health` -> `200` (`PASS`)
  - `/api/ready` -> `200` (`PASS`)
  - `/api/v1/admin/analytics` (unauthenticated) -> `401` (`PASS`, RBAC intact)
- **Nginx (`/etc/nginx/conf.d/bankscart.conf`):**
  ```nginx
  listen 80 default_server;
  listen [::]:80 default_server;
  server_name 129.225.77.49 _;
  allow 223.181.106.144;
  allow 127.0.0.1;
  deny all;
  ```
- **Firewalld (`public` active):** `rule family="ipv4" source address="223.181.106.144/32" port port="22" protocol="tcp" accept` (`fail2ban_sshd=inactive`).

---

## 2. Exact Owner Action Required

Neither Nginx nor `firewalld` was modified without owner authorization, and staging was not exposed publicly. To restore operator access from the rotated public IP (`223.181.105.75`) or an owner-approved VPN/CIDR, authorize updating `/etc/nginx/conf.d/bankscart.conf` (`allow 223.181.105.75;`) and adding a `firewalld` rich rule for `223.181.105.75/32` on port `22`.
