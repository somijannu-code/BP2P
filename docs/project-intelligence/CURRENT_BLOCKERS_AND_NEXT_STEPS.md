# Current Blockers and Next Steps

Updated 23 Dec 2026. Neon (Ohio, USA — to be moved into India, see owner action 0) is on migration `074/074` (`APPLIED_AND_VERIFIED` 23 Dec); the whole loan journey was run live on the Neon sandbox on 22 Dec (docs/implementation/phase-85/live-sandbox-journey-2026-12-22.json).

## Owner actions
0. **Move the data into India before onboarding anyone else.** RBI's P2P Directions 2025, para 22(10), require platform and participant data on hardware in India; the sandbox database is on Neon in Ohio (USA) and already holds one real person's KYC data. Neon has no Indian region, so create PostgreSQL 17+ in India (Supabase Mumbai is quickest for the sandbox; AWS RDS Mumbai/Hyderabad or Azure Central/South India also work), then run `npx tsx scripts/ops/neon-move-to-india.ts --copy`. Move Upstash to a Mumbai-primary database too. Steps: `docs/operations/DATA_RESIDENCY_INDIA.md`.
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
0. Hosting: Neon is in us-east-2 and the app runs in India (~250 ms per query). Once the database is in India (owner action 0), run the app server in the same Indian region too: required for production by para 22(10) ("store and process"), and pages get several times faster. The slowest screens were already parallelised (Phase 85).
1. Exercise a cooling-off exit and a write-off recovery end to end on Neon.
2. Plan major dependency upgrades (React 19, Tailwind 4, ESLint 10, TypeScript 7, ioredis 6, pg 9) — deferred deliberately. Database URLs are already pinned to strict TLS (`withStrictSslMode`), so pg 9 will not weaken certificate checks.
3. Remaining API-only staff routes are listed (with reasons) in `docs/architecture/UNUSED_ROUTES.md`.

Done on 23 Dec (Phase 88): the RBI quarterly return (RBI P2P Directions 2025, para 75).

- **Admin → RBI quarterly return** produces the statements due at the RBI Regional Office within 15 days after each quarter ends: loans (75(1)), escrow funds (75(2)) and complaints (75(3)), with a CSV copy.
- Each section checks itself. Loans add up and match the published portfolio figures. Escrow balances are not negative, and every rupee is matched to what it is held for. Complaints add up.
- The leverage ratio (75(4)) is left to the company accounts.
- Live on Neon (quarter to 23 Dec): 3 loans paid out (₹60,000), 2 closed (1 by cooling-off exit), ₹36,867.92 outstanding. Escrow 1 holds ₹900, all of it fees withheld at payout. 1 borrower complaint is open. All checks pass (`docs/implementation/phase-88/live-check-2026-12-23.json`).
- Sandbox figures are marked "not for filing"; nothing is due until registration. Runbook: `docs/operations/RBI_QUARTERLY_RETURN.md`.

Done on 23 Dec (Phase 87): business-continuity servicing register (RBI P2P Directions 2025 paras 9(4), 56, 58).

- **Admin → Business continuity** builds one record of every live loan: terms, agreement text, full schedule, each lender's share and what they are owed, money in transit, escrow balances, and contacts (masked bank and PAN only). It reconciles the record and encrypts it with a one-time key.
- Dual control: ADMIN or COMPLIANCE asks; a different person approves and sees the key once; only the requester downloads the file. The file is kept for 7 days. Every step is audited.
- Handover to a successor servicer stays blocked until the Board-approved BCP, a servicing agreement and participant consent exist (paras 33, 48).
- Open a file offline with `scripts/ops/bcp-register-open.ts`.
- Live preview on Neon: 1 live loan, 2 closed, outstanding principal ₹36,867.92, all checks passed.
- Migration 070 applied on Neon on 23 Dec. First live drill passed: a register was requested, approved by a second person, downloaded and opened (`docs/implementation/phase-87/live-drill-2026-12-23.json`).
- Repeat the drill monthly; the compliance centre shows it as overdue after 35 days.

Done on 23 Dec (Phase 86): data residency. `/api/ready`, Admin → Integrations and the staging preflight now say whether the database is in India (from the host name, or a declared `DATABASE_REGION` when the host hides it). New owner-run tool `scripts/ops/neon-move-to-india.ts` copies the Neon sandbox into an Indian PostgreSQL: one consistent snapshot, encrypted backup, single-transaction restore, then a table-by-table, rupee-by-rupee check. Rehearsed on two local PostgreSQL servers with all 69 migrations (`docs/implementation/phase-86/local-rehearsal-2026-12-23.json`). The migration tool and sandbox UAT scripts accept the new database after the move.

Done on 23 Dec (Phase 85): live-journey fixes — agreement-ready notifications now sent; officer-verified customers no longer asked to verify again; cooling-off exits leave the published outstanding book; overdue recalculation can be scoped and refuses future dates outside a scoped sandbox run; lender dashboard ~4x and admin analytics ~7x faster.

Done on 22 Dec (Phase 84): customer sign-in security (change password, devices and sign-out, optional two-step sign-in, new-device and change alerts); lender saved searches with new-listing alerts (notify only) and a watchlist; "How your money is spread" on lender analytics (information only).

Also done on 22 Dec: public landing, header, footer and password reset in Hindi (risk notices stay authoritative English with a Hindi convenience line); "/" and /reset-password follow the language cookie; strict `sslmode=verify-full` for node-postgres; launchd installer for daily jobs; Phase 83 tests.

## Board / legal decisions
Pricing grid; servicing policy (14-day funding window, ₹300 + GST penal charge — disclosed, not levied, 14-day extension cap); eligibility policy `BANKSCART_POLICY_2025_V1`; prepayment / interest waiver (early payoff blocked); fee collection (F65-12); servicing fee and TDS on lender interest (F65-18); T+1 calendar vs working days (F65-9); first-period interest for EMI-day choice; statutory NPA norms; Grievance Officer appointment.

## External / regulatory (blocks live operation)
RBI CoR and NOF; trustee and escrow bank; sponsor bank (eNACH/UPI); CIC memberships; CKYC; live KYC/eSign contracts and DPAs; IS audit and penetration test; Deepvue signed webhooks, device-intelligence SDK key, PAN Plus availability. Each requires authentic documentation; then the evidence registry, then per-flag written approval to switch any `LIVE_*` flag.
