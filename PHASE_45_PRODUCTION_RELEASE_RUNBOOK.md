# PHASE 45 — PRODUCTION RELEASE RUNBOOK

**Target Environment:** Production Application Infrastructure (`NODE_ENV=production`, `APP_ENV=production`, `FINANCIAL_ENVIRONMENT=sandbox` until Phase 46 authorization)  
**Verified Staging Reference SHA:** `3e9f6081843ba9dca36035ed0bc8b9878255ada0`

## 1. Pre-Deployment Gate
1. Run `npx tsx scripts/ops/bankscart-owner-handoff-preflight.ts --env-file <PROD_ENV_FILE>` and confirm `MISSING=0` and `PRESENT_UNVALIDATED=0` for all required infra items.
2. Confirm `PROD_DATABASE_URL` host/database differs from staging `DATABASE_URL`.
3. Confirm `FINANCIAL_ENVIRONMENT=sandbox` and all `LIVE_*_ENABLED=false` for initial infra cutover.

## 2. Database Migration Procedure (Isolated Production DB)
1. Take and verify a pre-migration snapshot/backup of the empty or existing production PostgreSQL instance.
2. Apply forward-only migrations `001`–`039` in order via the project migration runner (`src/db/migrate.ts`).
3. Verify `SELECT count(*)::int FROM schema_migrations;` returns `39`.

## 3. Process, Nginx, TLS & Domain Cutover
1. Configure `/etc/bankscart/bankscart.env` (`chmod 600`, `chown bankscart:bankscart`) using `.env.production.example` as template (placeholders replaced securely).
2. Confirm `bankscart.service` binds strictly to `127.0.0.1:3000` (`NODE_OPTIONS=--max-old-space-size=384`).
3. Verify DNS `A` record matches `OCI_RESERVED_IP`: `dig +short <MAIN_DOMAIN>`.
4. Run `sudo bash /var/www/bankscart/scripts/ops/bankscart-cutover-and-rotate.sh cutover-https <MAIN_DOMAIN>`.
5. Verify `sudo certbot renew --dry-run` and `curl -I https://<MAIN_DOMAIN>/api/health`.

## 4. Verification & Rollback
1. Verify `/api/health` (`200 UP`), `/api/ready` (`200 READY`, `39/39` migrations, `REAL_REDIS`), and `/api/v1/admin/analytics` (`401`).
2. Verify `scripts/ops/bankscart-ops-check.sh` passes.
3. **Rollback:** Restore prior `/var/backups/bankscart-predeploy/pre-phase*.tar.gz` archive and `bankscart.env.bak.<ts>`, then `sudo systemctl restart bankscart.service`.
