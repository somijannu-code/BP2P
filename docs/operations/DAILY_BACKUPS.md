# Daily encrypted backups on your Mac

A copy of the sandbox database is saved every day at 13:15, encrypted, on your Mac. It works for the current Neon database and, after the move, for the one in India. The app doesn't need to be running.

## Set it up (once)

```
zsh scripts/ops/install-daily-backup.sh
```

It takes a backup, installs the daily job, and then checks that the job works on its own. If macOS blocks it, the script says what to change.

**Then save a copy of the key** (`~/.bankscart-backup-keys/daily-backup.key`) in your password manager. Without the key no backup can be opened, by you or by anyone else.

## What it does

- Reads the database; it never changes it.
- Encrypts the copy (AES-256-GCM), opens it again and checks that the tables are there. Only then does it count as a good backup.
- Keeps every copy from the last 14 days, and the first copy of each of the last 6 months. Older ones are removed only after a new good one exists.
- Shows a notification on the Mac if a backup fails.

Check it at any time: `npm run backup:daily -- --status`

## Restoring

1. Create a new, empty PostgreSQL database. Never restore over the one in use.
2. Open the backup outside the project folder:
   `npm run backup:daily -- --open ~/.bankscart-backups/<file> --to ~/restore.dump`
3. Load it: `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname "<new database>" ~/restore.dump`
4. Delete `~/restore.dump`. It holds personal data and is not encrypted.

If you restore into Supabase, turn its Data API off first (see DATA_RESIDENCY_INDIA.md).

## Limits

- The backup and the key are on the same Mac. If the Mac is lost, so are the backups. This is a stop-gap until there is a storage bucket in India.
- It covers the database only, not `.env.local`. Without the encryption keys in that file, the encrypted personal data inside a backup can't be read. Keep a copy of `.env.local` in your password manager too.
