# Current Blockers and Next Steps

Updated 23 Dec 2026. Neon is on migration 069 (APPLIED_AND_VERIFIED); the whole loan journey was run live on the Neon sandbox on 22 Dec (docs/implementation/phase-85/live-sandbox-journey-2026-12-22.json).

## Owner actions
1. **Push** the latest commits: `git push origin phase-57/integrity-closure`; check GitHub Actions, including the advisory `real-postgres` job (remove its `continue-on-error` after the first green run).
2. **Daily jobs schedule** (optional): `zsh scripts/ops/install-daily-jobs.sh` (runs at 00:20 and 17:40; see `docs/operations/SCHEDULED_JOBS.md`).
3. **Deepvue**: request the "PAN Verification" product (or switch the workflow's PAN step to PAN Plus) and ask for their recommended face-match score (draft policy uses 60).
4. Keep `DOCUMENT_VAULT_MASTER_KEY`, `DOCUMENT_VAULT_TOKEN_SECRET` and `CRON_SECRET` in a password manager.
5. **Email** provider (+ verified domain); **SMS/OTP** provider with DLT templates. Until then emails go to the sandbox outbox (`/admin/outbox`).
6. **https `APP_BASE_URL`, fixed server IP**, Deepvue IP and DigiLocker redirect allow-lists.
7. Monitoring (`ALERT_WEBHOOK_URL`), `UN_SANCTIONS_XML_URL`, scheduled encrypted backups, KMS, optional ClamAV.
8. Decide: sign-in for marketplace listing GETs; overdue-stats access for collections/compliance/audit; confirm exposure-cap reading.
9. Delete the untracked `_to_delete/` folder.

## Engineering (agent-doable; none blocking sandbox use)
0. Hosting choice affects speed: Neon is in us-east-2 and the app in India (~250 ms per query). Same-region hosting (e.g. Neon aws-ap-south-1 + a Mumbai app server) would make pages ~5x faster; the slowest screens were already parallelised (Phase 85).
1. Exercise a cooling-off exit and a write-off recovery end to end on Neon.
2. Plan major dependency upgrades (React 19, Tailwind 4, ESLint 10, TypeScript 7, ioredis 6, pg 9) — deferred deliberately. Database URLs are already pinned to strict TLS (`withStrictSslMode`), so pg 9 will not weaken certificate checks.
3. Remaining API-only staff routes are listed (with reasons) in `docs/architecture/UNUSED_ROUTES.md`.

Done on 23 Dec (Phase 85): live-journey fixes — agreement-ready notifications now sent; officer-verified customers no longer asked to verify again; cooling-off exits leave the published outstanding book; overdue recalculation can be scoped and refuses future dates outside a scoped sandbox run; lender dashboard ~4x and admin analytics ~7x faster.

Done on 22 Dec (Phase 84): customer sign-in security (change password, devices and sign-out, optional two-step sign-in, new-device and change alerts); lender saved searches with new-listing alerts (notify only) and a watchlist; "How your money is spread" on lender analytics (information only).

Also done on 22 Dec: public landing, header, footer and password reset in Hindi (risk notices stay authoritative English with a Hindi convenience line); "/" and /reset-password follow the language cookie; strict `sslmode=verify-full` for node-postgres; launchd installer for daily jobs; Phase 83 tests.

## Board / legal decisions
Pricing grid; servicing policy (14-day funding window, ₹300 + GST penal charge — disclosed, not levied, 14-day extension cap); eligibility policy `BANKSCART_POLICY_2025_V1`; prepayment / interest waiver (early payoff blocked); fee collection (F65-12); servicing fee and TDS on lender interest (F65-18); T+1 calendar vs working days (F65-9); first-period interest for EMI-day choice; statutory NPA norms; Grievance Officer appointment.

## External / regulatory (blocks live operation)
RBI CoR and NOF; trustee and escrow bank; sponsor bank (eNACH/UPI); CIC memberships; CKYC; live KYC/eSign contracts and DPAs; IS audit and penetration test; Deepvue signed webhooks, device-intelligence SDK key, PAN Plus availability. Each requires authentic documentation; then the evidence registry, then per-flag written approval to switch any `LIVE_*` flag.
