# PHASE 55 — OWNER ACTION CHECKLIST

**Final Classification:** `PRODUCTION_READINESS_BLOCKED`

---

## P0 — Security & Credential Hygiene (Immediate)
1. **Rotate Phase 42 Exposed Credentials:** Rotate Neon staging `DATABASE_URL` and Upstash `REDIS_URL` tokens directly via provider consoles and inject into `/etc/bankscart/bankscart.env` over SSH (never via chat).
2. **Keep Staging Isolated & Locked:** Maintain `FINANCIAL_ENVIRONMENT=sandbox` and all `11` `LIVE_*_ENABLED=false`; do not connect staging to production DB or modify `crm-server` / `subnet-crm-server`.

## P1 — Production Infrastructure & Disaster Recovery (Owner Approval Required)
3. **Provision Isolated Production Infrastructure:** Dedicated OCI compartment, VCN/subnets (separate from `crm-server`), >= 2–4 GiB RAM compute / HA tier, OCI Reserved Public IP, `MAIN_DOMAIN` DNS, TLS 1.2/1.3 (`443`), and isolated production PostgreSQL 16 (`PROD_DATABASE_URL`) + HA TLS Redis.
4. **Provision Off-Box WORM Storage & Execute DR Drill:** Create OCI/S3 bucket with Object Lock + KMS, inject `BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`, and `BACKUP_ALERT_WEBHOOK_URL`, schedule automated backups, and execute a **verified PostgreSQL restore test** into an isolated DB.
5. **Observability & Alerting:** Configure external `/api/health` + `/api/ready` uptime monitors, DB/Redis alerts, off-box log aggregation, and on-call escalation.

## P2 — Live Financial Providers & Regulatory Evidence (Before Any Live Financial Unlock)
6. **Build & Test Live Provider Adapters:** Implement live HTTP adapters and supply production credentials for ICICI Trustee Escrow, Payment Gateway & eNACH, eSign, KYC/CKYC/CIC Bureau, Fineract GL, Email/SMS/OTP, and WhatsApp (if required), then complete live-provider UAT.
7. **Attach Documentary Regulatory Evidence:** Provide verified RBI Certificate of Registration (CoR), Statutory Auditor >= ₹2 Cr NOF certificate, ICICI Trustee & Board approvals, and DPDP compliance records.
