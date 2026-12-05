# PHASE 56.2 — STAGING ACCESS REVIEW

**Status:** `OWNER_INPUT_REQUIRED` (Allowlist Update) / `PASS` (Loopback App Health & RBAC)  
**Staging Target:** `129.225.77.49` (`bankscart-staging-app-01`)

---

## 1. Root Cause of Phase 56.1 HTTP 403

- **Verified Nginx Rule (`/etc/nginx/conf.d/bankscart.conf`, `phase56-1-http-check`):**
  ```nginx
  # Temporary HTTP-only staging access restriction (allowlist)
  allow 223.181.106.144;
  allow 127.0.0.1;
  deny all;
  ```
- **Current Operator Public IP (`curl -s https://checkip.amazonaws.com`):** `223.181.105.75` (rotated overnight from `223.181.106.144`).
- **Action Taken:** Per Stage 6 (`Correct the allowlist only after owner authorization. Do not expose staging publicly.`), Nginx allowlist was **not** modified without explicit owner approval, and `crm-server` / `subnet-crm-server` were untouched.

## 2. Verified Loopback Staging State (`phase56-1-http-check`, `SUCCEEDED`, `exit-code: 0`)

- `http://127.0.0.1:3000/api/health` -> `HTTP 200` (`PASS`)
- `http://127.0.0.1:3000/api/ready` -> `HTTP 200` (`PASS`)
- `http://127.0.0.1:3000/api/v1/admin/analytics` (unauthenticated) -> `HTTP 401` (`PASS`, RBAC intact)

**Required Owner Authorization:** Confirm whether to add `223.181.105.75` (or an owner-approved CIDR/VPN) to `/etc/nginx/conf.d/bankscart.conf` and `firewalld`.
