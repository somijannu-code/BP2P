# Neon sandbox migration evidence

Each `neon-migration-<versions>-evidence.json` is written by the owner-run script
`scripts/ops/neon-migrate-with-backup.ts` on the owner's Mac. The files hold step results, a
redacted database host suffix, backup hashes and key-file *paths* only — no connection strings,
passwords or keys. Original evidence files are never edited; corrections are recorded here.

## Correction — `neon-migration-062-063-evidence.json` (21 Dec 2026)

The file says `ABORTED_NO_CHANGES_APPLIED`. That outcome is **wrong**:

- The run's preflight found `062` and `063` pending (`appliedCount: 61`), took and verified an
  encrypted backup (about 70 s), then called the migration runner.
- While the backup ran, migration file `064_listing_deadline_extensions_and_write_off_recoveries.sql`
  was written into `src/db/migrations/`. The runner applied every pending file — **062, 063 and
  064** — and only then did the script notice the applied set differed from `--expect=062,063`.
  Its abort path still reported "no changes".
- Proof that 062–064 are applied and match the files on disk: the next run,
  `neon-migration-062-063-064-065-evidence.json`, reports `appliedCount: 64, pending: ["065"]`
  after the checksum preflight (every applied migration's SHA-256 must equal its file, or the
  script stops). `neon-migration-065-evidence.json` then applied 065: `APPLIED_AND_VERIFIED`.
- The pre-062 encrypted backup from that run exists, so a restore was possible had anything gone
  wrong.

`neon-migration-062-063-064-065-evidence.json` is also `ABORTED_NO_CHANGES_APPLIED`; that one is
correct (only 065 was pending, so it stopped before applying anything).

Fix: commit `2fa7c7f` — the script now re-checks the pending set and file checksums immediately
before applying, and if anything is applied after a mismatch it records
`APPLIED_UNEXPECTED_SET_CHECK_EVIDENCE` instead of claiming no changes.

## Current state

Neon sandbox `neondb`: migrations 001–065 applied (latest evidence: `neon-migration-065-evidence.json`).
