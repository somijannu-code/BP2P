# Scheduled jobs (Phase 72)

These jobs keep the platform current. Until a scheduler is set up they only run when staff press
**Run now** on the staff Overdue & collections screen.

| Job | What it does | When (IST) |
|---|---|---|
| `LENDER_PAYIN_T1_SWEEP` | Returns lender money not paid out to a borrower by T+1 and pays borrower repayments on to lenders (sandbox escrow) | Daily 17:30, before the T+1 cut-off |
| `DAILY_DELINQUENCY` | Updates days past due and SMA/NPA status for unpaid EMIs, then tells lenders when a loan they funded falls behind or becomes non-performing | Daily 00:30 |
| `CUSTOMER_REMINDERS` | Reminds borrowers of EMIs due in 3 days or today, and lenders of pay-ins due today (in-app, plus email when configured). Each reminder is sent once | Daily, with `DAILY` |
| `PORTFOLIO_SNAPSHOT` | Saves the public portfolio-performance figures (loans paid out, outstanding, on-time %, days-past-due buckets, NPA by payout month, lender losses, T+1) for every month that has ended and is not saved yet. Each month-end is saved once and never rewritten, so published history stays fixed | Daily, last in `DAILY` (acts only after a month ends) |
| `LISTING_EXPIRY` | Closes listings whose funding window (draft policy: 14 days from publication) ended without full funding; open lender commitments lapse and the borrower and lenders are told. Lenders pay in only after full funding and signing, so nothing is refunded; a listing with an agreement, formation in progress or any pay-in is skipped and reported | Daily, first in `DAILY` |
| `UN_SANCTIONS_REFRESH` | Reloads the UN Security Council consolidated sanctions list | Weekly, Monday 06:00 |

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
