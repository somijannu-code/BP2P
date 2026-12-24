# Scheduled jobs (Phase 72)

These jobs keep the platform current. Until a scheduler is set up they only run when staff press
**Run now** on the staff Overdue & collections screen.

| Job | What it does | When (IST) |
|---|---|---|
| `LENDER_PAYIN_T1_SWEEP` | Returns lender money not paid out to a borrower by T+1 and pays borrower repayments on to lenders (sandbox escrow) | Daily 17:30, before the T+1 cut-off |
| `DAILY_DELINQUENCY` | Updates days past due and SMA/NPA status for unpaid EMIs, then tells lenders when a loan they funded falls behind or becomes non-performing | Daily 00:30 |
| `CUSTOMER_REMINDERS` | Reminds borrowers of EMIs due in 3 days or today, and lenders of pay-ins due today (in-app, plus email when configured). Each reminder is sent once. Also puts customers' new bank accounts into use once their 24-hour wait has ended, and tells them | Daily, with `DAILY` |
| `PORTFOLIO_SNAPSHOT` | Saves the public portfolio-performance figures (loans paid out, outstanding, on-time %, days-past-due buckets, NPA by payout month, lender losses, T+1) for every month that has ended and is not saved yet. Each month-end is saved once and never rewritten, so published history stays fixed | Daily, last in `DAILY` (acts only after a month ends) |
| `LENDER_MONTHLY_STATEMENTS` | Makes last month's statement for every lender with activity and tells them it is ready (in-app and email, unless they switched monthly summaries off). Each statement is made once and never rewritten; a second run only picks up lenders that were missed. Needs migration 081 | With `DAILY`, on the 1st, 2nd and 3rd only |
| `LISTING_EXPIRY` | Closes listings whose funding window (draft policy: 14 days from publication) ended without full funding; open lender commitments lapse and the borrower and lenders are told. Lenders pay in only after full funding and signing, so nothing is refunded; a listing with an agreement, formation in progress or any pay-in is skipped and reported | Daily, first in `DAILY` |
| `COMPLAINT_DEADLINES` | Checks open complaints: acknowledgement later than 48 hours, 20, 25 and 28 days old, and past one month (RBI para 51). Sends one operations alert a day with counts only (when `ALERT_WEBHOOK_URL` is set); the Complaints page always shows the counts | Daily, with `DAILY` |
| `UN_SANCTIONS_REFRESH` | Reloads the UN Security Council consolidated sanctions list | Weekly, Monday 06:00 |
| `CUSTOMER_RESCREENING` | Checks every customer against the lists again when a list has changed or 20 days have passed. Finishes only when everyone could be checked. Stops, and says which list, if any list (including the Home Ministry's) was never loaded or is over 24 hours old | Runs by itself straight after `UN_SANCTIONS_REFRESH` |
| `KYC_REFRESH_REMINDERS` | Tells customers 30 days before their KYC refresh, on the day, and monthly after. Each reminder is sent once | Daily, with `DAILY` |

Each daily job runs at most once per business date; calling it again the same day is a no-op, so a
retrying scheduler is safe. The MHA UAPA list is published as PDF only and is loaded by compliance
staff, not downloaded.

## 1. Set the secret on the server

```
CRON_SECRET=<random string, at least 24 characters>     # e.g. openssl rand -hex 32
ALERT_WEBHOOK_URL=<https Slack/Teams/other webhook>     # optional: alerts on failed jobs and server errors
UN_SANCTIONS_XML_URL=                                   # optional override; defaults to the UN's official URL
```

Without `CRON_SECRET` the endpoint answers 503 and nothing runs.

## 2. Call the endpoint on a schedule

```
curl -fsS -X POST "$APP_BASE_URL/api/v1/internal/cron/run" \
  -H "x-cron-secret: $CRON_SECRET" -H "Content-Type: application/json" \
  -d '{"job":"DAILY"}'                     # expiry + sweep + overdue check + reminders + month-end snapshot

curl -fsS -X POST "$APP_BASE_URL/api/v1/internal/cron/run" \
  -H "x-cron-secret: $CRON_SECRET" -H "Content-Type: application/json" \
  -d '{"job":"UN_SANCTIONS_REFRESH"}'      # weekly
```

A non-2xx answer means a job failed (an alert is also sent when `ALERT_WEBHOOK_URL` is set).

### Example: server crontab (server clock in IST)

```
30 17 * * *  /usr/local/bin/bankscart-cron DAILY
30 0  * * *  /usr/local/bin/bankscart-cron DAILY
0  6  * * 1  /usr/local/bin/bankscart-cron UN_SANCTIONS_REFRESH
```

### Example: GitHub Actions (not enabled; copy to `.github/workflows/` to use)

GitHub cron is UTC: 17:30 IST = 12:00 UTC, 00:30 IST = 19:00 UTC, Monday 06:00 IST = Monday 00:30 UTC.

```yaml
name: scheduled-jobs
on:
  schedule:
    - cron: '0 12 * * *'
    - cron: '0 19 * * *'
    - cron: '30 0 * * 1'
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - run: |
          JOB=DAILY; [ "${{ github.event.schedule }}" = "30 0 * * 1" ] && JOB=UN_SANCTIONS_REFRESH
          curl -fsS -X POST "${{ secrets.APP_BASE_URL }}/api/v1/internal/cron/run" \
            -H "x-cron-secret: ${{ secrets.CRON_SECRET }}" -H "Content-Type: application/json" \
            -d "{\"job\":\"$JOB\"}"
```

## Running the jobs on the sandbox from your Mac (Phase 82)

`CRON_SECRET` is now set in `.env.local` (generated, 48 random bytes; keep a copy in your password manager). With the dev server running (`npm run dev`):

```bash
npm run jobs:daily                                # DAILY: listing expiry, pay-in sweep, overdue check, reminders, month-end snapshot
npm run jobs:daily -- --job UN_SANCTIONS_REFRESH  # weekly sanctions list reload
```

The script posts to `http://localhost:3000/api/v1/internal/cron/run` with the `x-cron-secret` header and prints each job's outcome only. It refuses any target other than localhost unless you pass `--target https://…` (never plain http to another host), and it never prints the secret. Jobs are idempotent per business date, so running twice is safe.

### Schedule it automatically on the Mac (sandbox only)

**launchd (recommended on macOS).** One command installs it (runs at 00:20 and 17:40 daily; a time missed while the Mac sleeps runs at the next wake):

```bash
zsh scripts/ops/install-daily-jobs.sh            # install or update
launchctl kickstart gui/$(id -u)/com.bankscart.daily-jobs   # run once now
tail -n 20 ~/Library/Logs/bankscart-daily-jobs.log           # job outcomes only
zsh scripts/ops/install-daily-jobs.sh --remove   # stop and remove
```

The installer fills in this folder and your npm path from `scripts/ops/launchd/com.bankscart.daily-jobs.plist.template`, checks that `CRON_SECRET` is set in `.env.local` (without printing it) and validates the plist with `plutil`.

**cron (alternative).** `crontab -e` and add (Mac clock in IST):

```
20 0 * * *  cd /Users/apple/Downloads/lendenclub-p2p-platform && /bin/zsh -lc 'npm run jobs:daily' >> /tmp/bankscart-jobs.log 2>&1
40 17 * * * cd /Users/apple/Downloads/lendenclub-p2p-platform && /bin/zsh -lc 'npm run jobs:daily' >> /tmp/bankscart-jobs.log 2>&1
0 3 * * 1   cd /Users/apple/Downloads/lendenclub-p2p-platform && /bin/zsh -lc 'npm run jobs:daily -- --job UN_SANCTIONS_REFRESH' >> /tmp/bankscart-jobs.log 2>&1
```

The Mac must be awake and the dev server running at those times. On a real server use the platform's scheduler instead (see above) with an https target.
