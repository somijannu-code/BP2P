# PHASE 46 — UPDATED OWNER ACTION CHECKLIST

All credentials must be injected directly via secure SSH / protected server-side environment files (never in chat, Git, or reports).

1. **Direct-SSH Credential Rotation (Neon & Upstash):**
   - Rotate `neondb_owner` password in Neon Console -> run `sudo bash /var/www/bankscart/scripts/ops/bankscart-cutover-and-rotate.sh rotate-db-url` and set `OWNER_AUTH_NEON_ROTATION=true`.
   - Regenerate Upstash Redis token -> update `REDIS_URL=rediss://...` and set `OWNER_AUTH_REDIS=true` in `/etc/bankscart/bankscart.env` (`chmod 600`), then restart `bankscart.service`.
2. **Isolated Production PostgreSQL:**
   - Provision dedicated production PostgreSQL 16 DB -> inject `PROD_DATABASE_URL` + `OWNER_AUTH_PROD_DATABASE=true` -> take pre-migration backup -> run migrations `001`–`039`.
3. **Encrypted S3 Off-Site Backup & Isolated Restore DR:**
   - Supply `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_ENCRYPTION_KEY` (64 hex chars), `OWNER_AUTH_S3_BACKUP=true`.
   - Run `npx tsx scripts/ops/bankscart-backup-verify.ts` and an isolated restore test.
4. **Network, Domain & HTTPS Cutover:**
   - Approve & attach `OCI_RESERVED_IP` (`OWNER_AUTH_RESERVED_IP=true`), confirm `MAIN_DOMAIN` (`OWNER_AUTH_DOMAIN=true`), create DNS `A` record (`OWNER_AUTH_DNS=true`), authorize `cutover-https` (`OWNER_AUTH_HTTPS_CUTOVER=true`).
5. **Security & Notification Integrations:**
   - Supply OIDC (`OIDC_*`, `OWNER_AUTH_OIDC=true`), SMTP (`SMTP_*`, `OWNER_AUTH_EMAIL=true`), SMS/OTP (`SMS_*`, `OWNER_AUTH_SMS=true`), and Monitoring (`ALERT_WEBHOOK_URL`, `OWNER_AUTH_MONITORING=true`).
6. **Documentary Regulatory Evidence:**
   - Attach signed records for all 11 items in `PHASE_46_REGULATORY_EVIDENCE_STATUS.md`.
