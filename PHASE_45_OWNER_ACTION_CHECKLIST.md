# PHASE 45 — MINIMAL PRIORITIZED OWNER ACTION CHECKLIST

All items below must be completed by the owner/authorized operators via secure server-side injection (never in chat, Git, or reports).

## Priority 1 — Credential Incident Closure (Immediate)
1. **Neon Staging Password Rotation (Direct SSH):**
   - Rotate the `neondb_owner` password in the Neon Console.
   - SSH to `129.225.77.49` and run:
     `sudo bash /var/www/bankscart/scripts/ops/bankscart-cutover-and-rotate.sh rotate-db-url`
   - Set `OWNER_AUTH_NEON_ROTATION=true` in `/etc/bankscart/bankscart.env`.
2. **Upstash Redis Token Regeneration (Direct SSH):**
   - Revoke/regenerate the Upstash token in the Upstash Console.
   - Update `REDIS_URL=rediss://...` and `OWNER_AUTH_REDIS=true` in `/etc/bankscart/bankscart.env` (`chmod 600`) and restart `bankscart.service`.

## Priority 2 — Isolated Production Database & Encrypted S3 DR
3. **Isolated Production PostgreSQL:**
   - Provision a dedicated production PostgreSQL 16 database (separate from staging `neondb`).
   - Inject `PROD_DATABASE_URL` and `OWNER_AUTH_PROD_DATABASE=true` into the production environment.
   - Run forward-only migrations `001`–`039` after taking a pre-migration backup.
4. **Encrypted Off-Site S3 Backup & Isolated Restore:**
   - Supply `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_ENCRYPTION_KEY` (64-char hex), and `OWNER_AUTH_S3_BACKUP=true`.
   - Execute `npx tsx scripts/ops/bankscart-backup-verify.ts` and an isolated restore test.

## Priority 3 — Network, Domain, HTTPS & Integrations
5. **OCI Reserved IP, Domain, DNS & HTTPS:**
   - Approve & attach `OCI_RESERVED_IP` (`OWNER_AUTH_RESERVED_IP=true`).
   - Confirm `MAIN_DOMAIN` (`OWNER_AUTH_DOMAIN=true`), create DNS `A` record (`OWNER_AUTH_DNS=true`), and authorize HTTPS cutover (`OWNER_AUTH_HTTPS_CUTOVER=true`) via `cutover-https`.
6. **External Security & Notification Providers:**
   - Inject OIDC (`OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OWNER_AUTH_OIDC=true`).
   - Inject SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `OWNER_AUTH_EMAIL=true`), SMS/OTP (`SMS_GATEWAY_URL`, `SMS_PROVIDER_API_KEY`, `OWNER_AUTH_SMS=true`), and Monitoring (`ALERT_WEBHOOK_URL`, `OWNER_AUTH_MONITORING=true`).

## Priority 4 — Dependency Security & Documentary Regulatory Evidence
7. **Next.js Security Upgrade:** Schedule controlled upgrade from `next@14.2.15` to patched release (resolving the 1 critical + 1 high `npm audit --omit=dev` advisories).
8. **Documentary Regulatory Evidence:** Attach signed PDFs/records for all 12 items in `PHASE_45_REGULATORY_EVIDENCE_REGISTER.md` before any Phase 46 live financial activation.
