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

Each prints a pass/fail summary and exits non-zero on failure. Recommended: a separate, manually triggered CI job with a PostgreSQL 16 service container for these four.
