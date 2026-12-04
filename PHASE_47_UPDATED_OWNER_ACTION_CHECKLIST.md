# PHASE 47 — UPDATED OWNER ACTION CHECKLIST

1. **Recover SSH & Deploy/Rollback Staging (`129.225.77.49`):**
   - Use OCI Serial Console or an unblocked admin IP to clear SSH `PerSourcePenalties` / `fail2ban` on `129.225.77.49`.
   - Deploy `bc2e259ef40428626ca1799b6c0676624db522df` (`npm ci --omit=dev` + webpack `.next` + `systemctl restart bankscart.service`) or roll back to `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz`.
   - Confirm `bankscart-ops-check.sh` passes and `/api/ready` returns `HTTP 200 READY` (`39/39` migrations, `REAL_REDIS`).
2. **Direct-SSH Credential Rotation:** Rotate Neon & Upstash credentials in consoles and inject via SSH (`rotate-db-url` and `/etc/bankscart/bankscart.env`).
3. **Production Infra & DR:** Supply `PROD_DATABASE_URL`, `BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`, `OCI_RESERVED_IP`, `MAIN_DOMAIN`, DNS/HTTPS auth, and OIDC/SMTP/SMS/monitoring credentials.
4. **Regulatory Evidence:** Attach signed documentary records for RBI CoR, ₹2 Crore NOF, Dual Escrow, eNACH/eSign, Fineract COA, KYC/AML Board policy, GRO appointment, and DPDP/InfoSec policies.
