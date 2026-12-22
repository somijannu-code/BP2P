# Test suites outside the main runner (Phase 79)

`npm test` (`tests/run-all-tests.ts`) runs everything on the in-memory PGlite database in 8 shards (CI). Five older suites were not registered. One now is; four need a real PostgreSQL server and stay manual.

| Suite | Needs | Status |
|---|---|---|
| `tests/phase-26/largest-remainder-property.test.ts` (`runLargestRemainderPropertyTestSuite`) | Nothing (pure property test, ~6,600 invariant checks) | **Registered in the main runner** |
| `tests/phase-13/postgres16-migrations-and-concurrency.test.ts` (`runStandalonePostgres16Suite`) | Real PostgreSQL 16 started by `embedded-postgres` (native binaries; multi-process) | Manual |
| `tests/phase-13/staging-e2e-regression.test.ts` (`runPhase13StagingE2ERegression`) | Same harness, plus the app's HTTP routes against that server | Manual |
| `tests/phase-13.1/encrypted-dr-and-adapters.test.ts` (`runPhase13_1ServiceAndDrSuite`) | Two embedded PostgreSQL 16 clusters (backup → encrypted dump → restore) and `pg_dump`/`pg_restore` | Manual |
| `tests/phase-15.2.2/real-postgres-concurrency.test.ts` (`runRealPostgresConcurrencyTests`) | A real PostgreSQL via `DATABASE_URL` (row locks across connections). Also invoked conditionally by Phase 15.2.3 | Manual |

Why they stay out of the main runner: they start real database processes (minutes, native binaries, ports and data directories) or need a real server, which PGlite (single connection) cannot stand in for. In the agent's Linux VM the embedded server starts but is terminated, so they were not run there.

## How to run them (on the Mac, sandbox only)

```bash
# Phase 13 PostgreSQL 16 migrations, concurrency and staging regression (embedded server, no network)
npx tsx scripts/run-phase-13-standalone-pg16-verification.ts

# Phase 13.1 encrypted backup / restore drill (embedded servers; needs PostgreSQL 18 client tools for pg_dump on newer setups)
NODE_ENV=test npx tsx tests/phase-13.1/encrypted-dr-and-adapters.test.ts

# Phase 15.2.2 real concurrency — point DATABASE_URL at a disposable LOCAL database, never Neon or production
DATABASE_URL=postgres://localhost:5432/bankscart_scratch NODE_ENV=test npx tsx tests/phase-15.2.2/real-postgres-concurrency.test.ts
```

Each prints a pass/fail summary and exits non-zero on failure.

## In CI (Phase 82)

`.github/workflows/ci.yml` job **`real-postgres`** ("Gate 5: Real PostgreSQL 16 suites (advisory)") runs all four on every push and pull request:

| Step | Suite(s) | Database |
|---|---|---|
| Phase 15.2.2 | `real-postgres-concurrency` | `postgres:16` service container, synthetic `DATABASE_URL` on `localhost:5432` (disposable, dies with the job) |
| Phase 13 | `postgres16-migrations-and-concurrency` + `staging-e2e-regression` (via `scripts/run-phase-13-standalone-pg16-verification.ts`) | `embedded-postgres` 16 started by the script on the runner |
| Phase 13.1 | `encrypted-dr-and-adapters` | Two embedded PostgreSQL 16 clusters; the runner's `pg_dump`/`pg_restore` |

- No real secrets: the job generates throwaway `ENCRYPTION_MASTER_KEY`, `BLIND_INDEX_SALT`, vault keys, `SESSION_SECRET` and `CRON_SECRET` with `openssl rand`, masks them in the log, and they vanish with the runner. `FINANCIAL_ENVIRONMENT=sandbox`, `NODE_ENV=test`.
- No staging hosts are needed: the "staging" regression drives the app's handlers in-process against the embedded server. Nothing reaches Neon, Deepvue or any provider.
- The job is `continue-on-error: true` (advisory) until its first green run on GitHub has been checked; then remove that line to make it a required gate.
- PostgreSQL 18 is not needed by these suites; Neon (PG18) compatibility is covered by the backup/restore drill on the Mac (`docs/operations/`).

