# Current Blockers and Next Steps

Updated 22 Dec 2026 (HEAD `3f3e2a1`; three commits ahead of `origin`). Priority order within each group.

## Owner actions
1. **Push** `771d497`, `eb26745`, `3f3e2a1`: `git push origin phase-57/integrity-closure`; check GitHub Actions on the new head. *(Not yet verified for these commits.)*
2. **Vault keys** (S1): `openssl rand -base64 48` ×2 → `.env.local` `DOCUMENT_VAULT_MASTER_KEY`, `DOCUMENT_VAULT_TOKEN_SECRET`; `npx tsx scripts/ops/vault-rekey.ts` then `--apply`; restart. Don't change `ENCRYPTION_MASTER_KEY` or `BLIND_INDEX_SALT`.
3. **Migration 066**: `npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=066` (run while no work is writing migration files).
4. **Scheduler**: set `CRON_SECRET` (24+ chars) and call `/api/v1/internal/cron/run` daily per `docs/operations/SCHEDULED_JOBS.md` (listing expiry, delinquency, reminders, snapshots, sanctions refresh).
5. **Email** provider (+ verified domain); **SMS/OTP** provider with DLT templates.
6. **https `APP_BASE_URL`, fixed server IP**, Deepvue IP and DigiLocker redirect allow-lists.
7. Monitoring (`ALERT_WEBHOOK_URL`), `UN_SANCTIONS_XML_URL`, scheduled encrypted backups, KMS, optional ClamAV.
8. Decide: other session's 9 uncommitted files (landing/login redesign, header/footer/css, AGENTS.md) — landing needs RBI disclaimer + help/performance links; login needs "Forgot password?".
9. Decide: sign-in for marketplace listing GETs; overdue-stats access for collections/compliance/audit; confirm exposure-cap reading.
10. Delete the untracked `_to_delete/` folder.

## Engineering (agent-doable; none blocking sandbox use)
1. After the owner applies 066 and sets keys: live-test KYC upload, file open and the four PDFs on Neon; live sweep of staff screens after Phase 79 menu changes.
2. Observe scheduled jobs on Neon once the scheduler runs (reminders, overdue alerts, listing expiry, snapshots); exercise a cooling-off exit and a write-off recovery end to end.
3. Add a CI job for the four real-Postgres suites (`docs/testing/MANUAL_SUITES.md`).
4. Staff screens for the 25 API-only staff capabilities listed in `docs/architecture/UNUSED_ROUTES.md` (or retire them).
5. Standalone deployment: add `outputFileTracingIncludes` for `assets/fonts` (PDFs read fonts from `process.cwd()/assets`).
6. Plan major dependency upgrades (React 19, Tailwind 4, ESLint 10, TypeScript 7, ioredis 6) — deferred deliberately.
7. Hindi for the public landing and login pages once the other session's changes are resolved; staff screens stay English.

## Board / legal decisions
Pricing grid; servicing policy (14-day funding window, ₹300 + GST penal charge — disclosed, not levied, 14-day extension cap); eligibility policy `BANKSCART_POLICY_2025_V1`; prepayment / interest waiver (early payoff blocked); fee collection (F65-12); servicing fee and TDS on lender interest (F65-18); T+1 calendar vs working days (F65-9); first-period interest for EMI-day choice; statutory NPA norms; Grievance Officer appointment.

## External / regulatory (blocks live operation)
RBI CoR and NOF; trustee and escrow bank; sponsor bank (eNACH/UPI); CIC memberships; CKYC; live KYC/eSign contracts and DPAs; IS audit and penetration test; Deepvue signed webhooks, device-intelligence SDK key, PAN Plus availability. Each requires authentic documentation; then the evidence registry, then per-flag written approval to switch any `LIVE_*` flag.
