# PHASE 56 — OWNER APPROVAL CHECKLIST

**Current Phase 56 Status:** `PHASE_56_PARTIALLY_COMPLETE`

---

1. **Rotate Phase 42 Exposed Credentials:** Rotate Neon staging `DATABASE_URL` and Upstash `REDIS_URL` in provider consoles and inject into `/etc/bankscart/bankscart.env` over SSH (never via chat).
2. **Approve & Provision Production OCI IaC:** Review [infrastructure/oci-prod/main.tf](file:///Users/apple/Downloads/lendenclub-p2p-platform/infrastructure/oci-prod/main.tf) and authorize paid provisioning (`bankscart-prod`, `bankscart-prod-vcn`, `VM.Standard.E4.Flex`, Reserved IP, KMS Vault, WORM Object Storage, Bastion).
3. **Provision Production DB, Redis, DNS & TLS:** Supply `PROD_DATABASE_URL`, production TLS Redis URL, `MAIN_DOMAIN` DNS cutover, and TLS 1.2/1.3 certificates.
4. **Connect Alerting & Execute Live DB Restore Drill:** Supply `BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`, `BACKUP_ALERT_WEBHOOK_URL`, and approve synthetic uptime monitors.
5. **Supply Live Financial Provider Adapters/Credentials & Regulatory Documents:** Escrow, PG/eNACH, eSign, KYC/CKYC/Bureau, Fineract, Email/SMS/OTP, WhatsApp, and verified RBI CoR / NOF / Trustee / Board / DPDP documents.
6. **Keep Safety Locks Active:** `FINANCIAL_ENVIRONMENT=sandbox` and all `11` `LIVE_*_ENABLED=false` until all above gates pass.
