# PHASE 48 — UPDATED OWNER ACTION CHECKLIST

1. **OCI Serial Console Recovery (`129.225.77.49`):**
   - Connect via OCI Console -> Serial Console, inspect `sshd` / `/var/log/secure` / `fail2ban`, and clear only the admin IP penalty.
2. **Deploy `bc2e259ef40428626ca1799b6c0676624db522df` (or Roll Back to `pre-phase46-3e9f608.tar.gz`):**
   - Verify `/var/backups/bankscart-predeploy/pre-phase46-3e9f608.tar.gz`, take a fresh backup, run `npm ci --omit=dev` + webpack `.next` deploy, restart `bankscart.service`, and verify `/api/ready` returns `HTTP 200 READY` (`39/39` migrations, `REAL_REDIS`) and `/api/v1/admin/analytics` returns `HTTP 401`.
3. **Direct-SSH Credential Rotation:** Rotate Neon & Upstash credentials in consoles and inject via SSH (`rotate-db-url` and `/etc/bankscart/bankscart.env`).
4. **Production Infra, DR & Regulatory Evidence:** Supply `PROD_DATABASE_URL`, `BACKUP_S3_*`, `BACKUP_ENCRYPTION_KEY`, `OCI_RESERVED_IP`, `MAIN_DOMAIN`, DNS/HTTPS auth, OIDC/SMTP/SMS/monitoring credentials, and attach documentary regulatory evidence.
