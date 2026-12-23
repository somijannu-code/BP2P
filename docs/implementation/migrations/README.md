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

## Correction — `neon-migration-070-evidence.json` (23 Dec 2026)

The file says `ABORTED_NO_CHANGES_APPLIED` (started 05:11:28Z). That is the record of a **second, identical
run** that found nothing pending (`appliedCount: 70, pending: []`) and stopped before doing anything. It
overwrote the record of the run that applied 070, and that overwritten copy is what commit `89407cd`
captured (its message describes the earlier run).

The run that applied 070 (started 05:08:22Z, finished 05:09:52Z) printed, in the owner's terminal:

- `[PASS] MIGRATION_PREFLIGHT — {"appliedCount":69,"pending":["070"]}`
- `[PASS] BACKUP — {"file":".staging-backups/neon/neondb-pre-070-2026-12-23T05-09-49-977Z.dump.enc", …
  "ciphertextSha256":"5c59bae79589e6acd22f5b3202f8870e169a3c9fccf813efe9e94cbd25b49907", "tocEntries":1761,
  "decryptRoundTrip":true}`
- `[PASS] APPLY — {"applied":["070_bcp_servicing_register_exports.sql"]}`
- `[PASS] POST_VERIFY — {"migrations":70,"latest":"070", …}`
- `Done: APPLIED_AND_VERIFIED.`

Independent checks, 23 Dec:

- **Preflight:** the second run's preflight (which checks every applied migration's SHA-256 against its file) reports 70 applied, none pending.
- **Backup:** the pre-070 encrypted backup is on disk, and its SHA-256 is `5c59bae7…b49907`, the value printed above.
- **Live use:** the first live continuity drill used the new table (`docs/implementation/phase-87/live-drill-2026-12-23.json`).

Fix: the script now treats a repeat run as a no-op ("Nothing to do", evidence untouched), and never overwrites a
record whose outcome is `APPLIED_AND_VERIFIED`. Anything later is written beside it as `…evidence.rerun-<time>.json`.

