// =============================================================================
// Phase 13 Workstreams B & C: Standalone PostgreSQL 16.15 Migrations,
// Least-Privilege Roles, Financial Integrity & 10 Independent-Connection
// Concurrency Scenarios
// NOTE: Runs strictly against genuine standalone PostgreSQL 16.15 TCP daemon
//       using independent `pg.Client` connections (NEVER PGlite WASM).
// =============================================================================

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client } from 'pg';
import { StagingPostgresHarness } from '../../scripts/staging-postgres-harness';
import { MigrationRunner } from '../../src/db/migrate';

export async function runStandalonePostgres16Suite(existingHarness?: StagingPostgresHarness): Promise<{
  passed: number;
  failed: number;
  pgVersion: string;
  errors: string[];
}> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  let pgVersion = '';

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err: any) {
      failed++;
      errors.push(`${name}: ${err.message}`);
      console.error(`  ✗ ${name}: ${err.message}`);
    }
  }

  const ownHarness = !existingHarness;
  const harness =
    existingHarness ||
    new StagingPostgresHarness({
      port: 5435,
      dataDir: path.join(process.cwd(), '.staging-pg16-data-concurrency'),
      database: 'lendenclub_staging',
    });

  console.log('\n=============================================================================');
  console.log('PHASE 13 STANDALONE POSTGRESQL 16.15 MIGRATION & CONCURRENCY VERIFICATION');
  console.log('=============================================================================');

  try {
    if (ownHarness) {
      pgVersion = await harness.start(true);
    } else {
      const vc = new Client({ connectionString: harness.config.appUrl });
      await vc.connect();
      const r = await vc.query<{ version: string }>('SELECT version();');
      pgVersion = r.rows[0].version;
      await vc.end();
    }
    console.log(`Standalone Database Engine: ${pgVersion}\n`);

    const migrationsDir = path.join(process.cwd(), 'src/db/migrations');

    // =========================================================================
    // PART 1: FRESH MIGRATION (ALL SQL) & LEAST-PRIVILEGE ROLE VERIFICATION
    // =========================================================================
    const allMigrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    const firstMigrationVersion = allMigrationFiles[0].slice(0, 3);
    const lastMigrationVersion = allMigrationFiles[allMigrationFiles.length - 1].slice(0, 3);
    console.log(`--- Part 1: Fresh Install (${firstMigrationVersion}-${lastMigrationVersion}), Checksums & Least-Privilege Roles ---`);

    const freshDb = await harness.recreateDatabase('lendenclub_fresh_verify');

    await test(`PG16-B1: Fresh standalone PG16 applies migrations ${firstMigrationVersion}-${lastMigrationVersion} via migrator role and is idempotent on re-run`, async () => {
      const migClient = new Client({ connectionString: freshDb.migratorUrl });
      await migClient.connect();
      try {
        const runner = new MigrationRunner(
          { query: (sql, params) => migClient.query(sql, params) as any },
          migrationsDir
        );
        const appliedFirst = await runner.migrate();
        assert.strictEqual(
          appliedFirst.length,
          allMigrationFiles.length,
          `Expected ${allMigrationFiles.length} migrations, got ${appliedFirst.length}`
        );

        const appliedSecond = await runner.migrate();
        assert.strictEqual(appliedSecond.length, 0, 'Idempotent re-run must apply 0 migrations');

        const recs = await migClient.query<{ version: string; checksum: string }>(
          'SELECT version, checksum FROM schema_migrations ORDER BY version ASC;'
        );
        assert.strictEqual(recs.rows.length, allMigrationFiles.length);
        assert.strictEqual(recs.rows[0].version, firstMigrationVersion);
        assert.strictEqual(recs.rows[recs.rows.length - 1].version, lastMigrationVersion);
        assert.deepStrictEqual(
          recs.rows.map((r) => r.version),
          allMigrationFiles.map((f) => f.slice(0, 3))
        );
      } finally {
        await migClient.end();
      }
    });

    await test('PG16-B2: Least-privilege app role (lendenclub_app) is NOSUPERUSER and blocked from DDL', async () => {
      const appClient = new Client({ connectionString: freshDb.appUrl });
      await appClient.connect();
      try {
        const roleRes = await appClient.query<{ rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean }>(
          `SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = current_user;`
        );
        assert.strictEqual(roleRes.rows[0].rolsuper, false, 'App user must NOT be superuser');
        assert.strictEqual(roleRes.rows[0].rolcreatedb, false, 'App user must NOT have CREATEDB');
        assert.strictEqual(roleRes.rows[0].rolcreaterole, false, 'App user must NOT have CREATEROLE');

        const sel = await appClient.query('SELECT count(*) FROM participants;');
        assert.strictEqual(Number(sel.rows[0].count), 0);

        let ddlRejected = false;
        try {
          await appClient.query('CREATE TABLE illegal_app_table (id INT);');
        } catch (err: any) {
          ddlRejected = err.code === '42501';
        }
        assert.strictEqual(ddlRejected, true, 'App user must be rejected with 42501 on CREATE TABLE');
      } finally {
        await appClient.end();
      }
    });

    await test(`PG16-B3: Upgrade path (001-013 -> existing data -> 014-${lastMigrationVersion}) preserves checksums & existing rows`, async () => {
      const upgDb = await harness.recreateDatabase('lendenclub_upgrade_verify');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldc-mig-upg-'));

      try {
        const allFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
        for (const f of allFiles.slice(0, 13)) {
          fs.copyFileSync(path.join(migrationsDir, f), path.join(tmpDir, f));
        }

        const migClient = new Client({ connectionString: upgDb.migratorUrl });
        await migClient.connect();

        const runner13 = new MigrationRunner(
          { query: (sql, params) => migClient.query(sql, params) as any },
          tmpDir
        );
        const applied13 = await runner13.migrate();
        assert.strictEqual(applied13.length, 13);

        await migClient.query(`
          INSERT INTO participants (id, participant_type, mobile_number, email, status)
          VALUES (701, 'BORROWER', '9833000701', 'upgrade.b701@example.in', 'ACTIVE');
        `);

        const runnerFull = new MigrationRunner(
          { query: (sql, params) => migClient.query(sql, params) as any },
          migrationsDir
        );
        const newlyApplied = await runnerFull.migrate();
        assert.deepStrictEqual(newlyApplied, allFiles.slice(13));

        const preserved = await migClient.query<{ email: string }>(
          'SELECT email FROM participants WHERE id = 701;'
        );
        assert.strictEqual(preserved.rows[0].email, 'upgrade.b701@example.in');

        // Verify checksum tampering fails closed
        fs.copyFileSync(path.join(migrationsDir, allFiles[13]), path.join(tmpDir, allFiles[13]));
        fs.appendFileSync(path.join(tmpDir, allFiles[0]), '\n-- TAMPERED COMMENT\n');
        let checksumMismatchCaught = false;
        try {
          const tamperRunner = new MigrationRunner(
            { query: (sql, params) => migClient.query(sql, params) as any },
            tmpDir
          );
          await tamperRunner.migrate();
        } catch (err: any) {
          checksumMismatchCaught = err.message.includes('Migration checksum mismatch');
        }
        assert.strictEqual(checksumMismatchCaught, true, 'Altered migration checksum must fail closed');

        // Verify failed migration rolls back atomically
        const badMigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldc-mig-fail-'));
        try {
          for (const f of allFiles) {
            fs.copyFileSync(path.join(migrationsDir, f), path.join(badMigDir, f));
          }
          const invalidVersion = String(Number(lastMigrationVersion) + 1).padStart(3, '0');
          fs.writeFileSync(
            path.join(badMigDir, `${invalidVersion}_invalid_migration.sql`),
            'CREATE TABLE should_rollback_tbl (id INT); SELECT * FROM nonexistent_table_xyz;'
          );
          let badMigFailed = false;
          try {
            const badRunner = new MigrationRunner(
              { query: (sql, params) => migClient.query(sql, params) as any },
              badMigDir
            );
            await badRunner.migrate();
          } catch {
            badMigFailed = true;
          }
          assert.strictEqual(badMigFailed, true);
          const tblCheck = await migClient.query(
            "SELECT to_regclass('public.should_rollback_tbl') AS exists;"
          );
          assert.strictEqual(tblCheck.rows[0].exists, null, 'Failed migration DDL must be rolled back');
        } finally {
          fs.rmSync(badMigDir, { recursive: true, force: true });
        }

        await migClient.end();
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    // =========================================================================
    // PART 2: 10 INDEPENDENT-CONNECTION CONCURRENCY & FINANCIAL INTEGRITY TESTS
    // =========================================================================
    console.log('\n--- Part 2: 10 Independent-Connection Standalone PG16 Concurrency Scenarios ---');

    const setupClient = new Client({ connectionString: freshDb.appUrl });
    await setupClient.connect();
    await setupClient.query(`
      INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
      VALUES ('PERSONAL_P2P', 'Prime Personal P2P Loan', 500000, 5000000, 3, 36, 1200, 2400, 200)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
      (1001, 'BORROWER', '9844001001', 'conc.b1001@example.in', 'ACTIVE'),
      (1002, 'BORROWER', '9844001002', 'conc.b1002@example.in', 'ACTIVE'),
      (2001, 'INDIVIDUAL_LENDER', '9844002001', 'conc.l2001@example.in', 'ACTIVE'),
      (2002, 'INDIVIDUAL_LENDER', '9844002002', 'conc.l2002@example.in', 'ACTIVE'),
      (2003, 'INDIVIDUAL_LENDER', '9844002003', 'conc.l2003@example.in', 'ACTIVE');

      INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
      (1001, 'SALARIED', 8000000, 'OWNED', 780, 2400),
      (1002, 'SALARIED', 7500000, 'OWNED', 770, 2500);

      INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert) VALUES
      (2001, 0, 10000000, false),
      (2002, 0, 10000000, false),
      (2003, 497000000, 3000000, true);

      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
      (1001, 1001, 'PERSONAL_P2P', 5000000, 12, 'Medical', 'LISTED'),
      (1002, 1001, 'PERSONAL_P2P', 5000000, 12, 'Education', 'LISTED'),
      (1003, 1002, 'PERSONAL_P2P', 5000000, 12, 'Working Capital', 'LISTED');

      INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status) VALUES
      (1001, 1001, 1001, 5000000, 0, 12, 1350, 1540, 447814, 'LISTED'),
      (1002, 1002, 1001, 5000000, 0, 12, 1350, 1540, 447814, 'LISTED'),
      (1003, 1003, 1002, 5000000, 0, 12, 1400, 1600, 448936, 'LISTED');
    `);
    await setupClient.end();

    async function commitSliceIndependent(params: {
      lenderId: number;
      loanId: number;
      borrowerId: number;
      amountPaise: number;
      idempotencyKey?: string;
      barrierDelayMs?: number;
    }): Promise<{ ok: boolean; error?: string }> {
      const c = new Client({ connectionString: freshDb.appUrl });
      await c.connect();
      try {
        await c.query('BEGIN ISOLATION LEVEL READ COMMITTED;');

        // Per-(lender, borrower) transaction advisory lock serializes exposure cap checks across multiple loans
        const lockKey = params.lenderId * 100000 + params.borrowerId;
        await c.query('SELECT pg_advisory_xact_lock($1);', [lockKey]);

        // Deterministic row-level locking on loan and lender profile
        const loanRes = await c.query<{ principal_amount_paise: string; funded_amount_paise: string }>(
          'SELECT principal_amount_paise, funded_amount_paise FROM loans WHERE id = $1 FOR UPDATE;',
          [params.loanId]
        );
        const lenderRes = await c.query<{
          active_platform_investments_paise: string;
          unallocated_escrow_float_paise: string;
          declared_outside_p2p_exposure_paise: string;
        }>(
          'SELECT active_platform_investments_paise, unallocated_escrow_float_paise, declared_outside_p2p_exposure_paise FROM lender_profiles WHERE participant_id = $1 FOR UPDATE;',
          [params.lenderId]
        );

        if (params.barrierDelayMs) {
          await new Promise((r) => setTimeout(r, params.barrierDelayMs));
        }

        if (params.idempotencyKey) {
          const idemRes = await c.query(
            `INSERT INTO idempotency_keys (key, user_id, endpoint, request_hash, response_status, response_body, locked_until)
             VALUES ($1, $2, '/api/v1/lender/investments/commit', 'hash', 200, '{}'::jsonb, CURRENT_TIMESTAMP + INTERVAL '1 day')
             ON CONFLICT (key) DO NOTHING
             RETURNING key;`,
            [params.idempotencyKey, params.lenderId]
          );
          if (idemRes.rows.length === 0) {
            await c.query('ROLLBACK;');
            return { ok: false, error: 'DUPLICATE_IDEMPOTENCY_KEY' };
          }
        }

        // Enforce ₹50,000 same-borrower cap (Paragraph 28) across all loans of this borrower
        const expRes = await c.query<{ total: string }>(
          `SELECT COALESCE(SUM(la.slice_amount_paise), 0) AS total
           FROM loan_allocations la
           JOIN loans l ON la.loan_id = l.id
           WHERE la.lender_id = $1 AND l.borrower_id = $2
             AND la.allocation_status IN ('PENDING_APPROVAL', 'APPROVED_BY_LENDER', 'ESIGNED', 'DISBURSED');`,
          [params.lenderId, params.borrowerId]
        );
        const currentBorrowerExp = BigInt(expRes.rows[0].total);
        if (currentBorrowerExp + BigInt(params.amountPaise) > 5000000n) {
          await c.query('ROLLBACK;');
          return { ok: false, error: 'RBI_PARA_28_SINGLE_BORROWER_CAP_EXCEEDED' };
        }

        // Prevent loan overfunding
        const remaining = BigInt(loanRes.rows[0].principal_amount_paise) - BigInt(loanRes.rows[0].funded_amount_paise);
        if (BigInt(params.amountPaise) > remaining) {
          await c.query('ROLLBACK;');
          return { ok: false, error: 'LOAN_OVERFUNDING_PREVENTED' };
        }

        // Enforce ₹50L aggregate lender cap (Paragraph 26) & available escrow float
        const activeInv = BigInt(lenderRes.rows[0].active_platform_investments_paise);
        const floatBal = BigInt(lenderRes.rows[0].unallocated_escrow_float_paise);
        const outsideExp = BigInt(lenderRes.rows[0].declared_outside_p2p_exposure_paise);
        if (floatBal < BigInt(params.amountPaise)) {
          await c.query('ROLLBACK;');
          return { ok: false, error: 'INSUFFICIENT_ESCROW_FLOAT' };
        }
        if (activeInv + BigInt(params.amountPaise) + outsideExp > 500000000n) {
          await c.query('ROLLBACK;');
          return { ok: false, error: 'RBI_PARA_26_AGGREGATE_LENDER_CAP_EXCEEDED' };
        }

        await c.query(
          `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
           VALUES ($1, $2, $3, 'APPROVED_BY_LENDER');`,
          [params.loanId, params.lenderId, params.amountPaise]
        );
        await c.query(
          `UPDATE loans SET funded_amount_paise = funded_amount_paise + $1 WHERE id = $2;`,
          [params.amountPaise, params.loanId]
        );
        await c.query(
          `UPDATE lender_profiles
           SET active_platform_investments_paise = active_platform_investments_paise + $1,
               unallocated_escrow_float_paise = unallocated_escrow_float_paise - $1
           WHERE participant_id = $2;`,
          [params.amountPaise, params.lenderId]
        );

        await c.query('COMMIT;');
        return { ok: true };
      } catch (err: any) {
        try {
          await c.query('ROLLBACK;');
        } catch {}
        return { ok: false, error: err.message };
      } finally {
        await c.end();
      }
    }

    // Scenario 1
    await test('PG16-C1: Two simultaneous lender commitments against same borrower serialize cleanly with 0 over-allocation', async () => {
      const [r1, r2] = await Promise.all([
        commitSliceIndependent({ lenderId: 2001, loanId: 1003, borrowerId: 1002, amountPaise: 3000000, barrierDelayMs: 50 }),
        commitSliceIndependent({ lenderId: 2002, loanId: 1003, borrowerId: 1002, amountPaise: 3000000, barrierDelayMs: 50 }),
      ]);
      const successes = [r1, r2].filter((r) => r.ok).length;
      const failures = [r1, r2].filter((r) => !r.ok).length;
      assert.strictEqual(successes, 1, 'Exactly one ₹30k commitment must succeed on a ₹50k loan');
      assert.strictEqual(failures, 1, 'Competing commitment exceeding remaining principal must be rejected');

      const verify = new Client({ connectionString: freshDb.appUrl });
      await verify.connect();
      const lRes = await verify.query<{ funded_amount_paise: string }>('SELECT funded_amount_paise FROM loans WHERE id = 1003;');
      assert.strictEqual(lRes.rows[0].funded_amount_paise, '3000000');
      await verify.end();
    });

    // Scenario 2
    await test('PG16-C2: Two concurrent commitments approaching ₹50,000 same-borrower limit enforce RBI Para 28', async () => {
      const [r1, r2] = await Promise.all([
        commitSliceIndependent({ lenderId: 2001, loanId: 1001, borrowerId: 1001, amountPaise: 3000000, barrierDelayMs: 40 }),
        commitSliceIndependent({ lenderId: 2001, loanId: 1002, borrowerId: 1001, amountPaise: 3000000, barrierDelayMs: 40 }),
      ]);
      const successes = [r1, r2].filter((r) => r.ok).length;
      const rejected = [r1, r2].find((r) => !r.ok);
      assert.strictEqual(successes, 1, 'Only 1 of two ₹30k commitments to same borrower may succeed');
      assert.strictEqual(rejected?.error, 'RBI_PARA_28_SINGLE_BORROWER_CAP_EXCEEDED');
    });

    // Scenario 3
    await test('PG16-C3: Concurrent commitments approaching ₹50L aggregate lender limit enforce RBI Para 26 & float ceiling', async () => {
      const [r1, r2] = await Promise.all([
        commitSliceIndependent({ lenderId: 2003, loanId: 1001, borrowerId: 1001, amountPaise: 2000000, barrierDelayMs: 40 }),
        commitSliceIndependent({ lenderId: 2003, loanId: 1003, borrowerId: 1002, amountPaise: 2000000, barrierDelayMs: 40 }),
      ]);
      const successes = [r1, r2].filter((r) => r.ok).length;
      assert.strictEqual(successes, 1, 'Exactly one ₹20k slice must succeed within ₹30k remaining headroom');

      const verify = new Client({ connectionString: freshDb.appUrl });
      await verify.connect();
      const lp = await verify.query<{ active_platform_investments_paise: string; unallocated_escrow_float_paise: string }>(
        'SELECT active_platform_investments_paise, unallocated_escrow_float_paise FROM lender_profiles WHERE participant_id = 2003;'
      );
      assert.strictEqual(lp.rows[0].active_platform_investments_paise, '499000000');
      assert.strictEqual(lp.rows[0].unallocated_escrow_float_paise, '1000000');
      await verify.end();
    });

    // Scenario 4
    await test('PG16-C4: Duplicate investment request with identical idempotency key produces exactly 1 allocation', async () => {
      const idemKey = 'idem_pg16_concurrent_slice_001';
      const [r1, r2] = await Promise.all([
        commitSliceIndependent({ lenderId: 2002, loanId: 1002, borrowerId: 1001, amountPaise: 500000, idempotencyKey: idemKey, barrierDelayMs: 30 }),
        commitSliceIndependent({ lenderId: 2002, loanId: 1002, borrowerId: 1001, amountPaise: 500000, idempotencyKey: idemKey, barrierDelayMs: 30 }),
      ]);
      const successes = [r1, r2].filter((r) => r.ok).length;
      const dupErr = [r1, r2].find((r) => !r.ok);
      assert.strictEqual(successes, 1, 'Exactly 1 concurrent idempotent request must execute');
      assert.strictEqual(dupErr?.error, 'DUPLICATE_IDEMPOTENCY_KEY');
    });

    // Scenario 5 & 6
    await test('PG16-C5 & C6: Concurrent repayment processing & double-entry allocation maintain exact integer paise balance', async () => {
      const cInit = new Client({ connectionString: freshDb.appUrl });
      await cInit.connect();
      await cInit.query(`
        INSERT INTO loan_servicing_accounts (
          id, loan_id, account_number,
          current_principal_outstanding_paise, total_principal_paid_paise,
          total_interest_paid_paise, current_dpd, dpd_bucket, status
        ) VALUES (
          8001, 1003, 'LDC-SVC-8001', 3000000, 0, 0, 0, 'CURRENT', 'ACTIVE'
        );
      `);
      const acctRes = await cInit.query<{ account_code: string }>(
        'SELECT account_code FROM ledger_accounts ORDER BY account_code ASC LIMIT 2;'
      );
      const dAcct = acctRes.rows[0].account_code;
      const cAcct = acctRes.rows[1].account_code;
      await cInit.end();

      async function processRepaymentIndependent(repayPrincipalPaise: number, repayInterestPaise: number, ref: string) {
        const c = new Client({ connectionString: freshDb.appUrl });
        await c.connect();
        try {
          await c.query('BEGIN ISOLATION LEVEL READ COMMITTED;');
          const row = await c.query<{ current_principal_outstanding_paise: string }>(
            'SELECT current_principal_outstanding_paise FROM loan_servicing_accounts WHERE id = 8001 FOR UPDATE;'
          );
          await new Promise((r) => setTimeout(r, 35));
          const outstanding = BigInt(row.rows[0].current_principal_outstanding_paise);
          assert.ok(outstanding >= BigInt(repayPrincipalPaise));

          await c.query(
            `UPDATE loan_servicing_accounts
             SET current_principal_outstanding_paise = current_principal_outstanding_paise - $1,
                 total_principal_paid_paise = total_principal_paid_paise + $1,
                 total_interest_paid_paise = total_interest_paid_paise + $2
             WHERE id = 8001;`,
            [repayPrincipalPaise, repayInterestPaise]
          );

          const totalPaise = repayPrincipalPaise + repayInterestPaise;
          const jeRes = await c.query<{ id: string }>(
            `INSERT INTO journal_entries (transaction_uuid, idempotency_key, source_event_type, source_event_ref, description, total_amount_paise)
             VALUES ($1, $2, 'REPAYMENT_REALIZED', $3, 'Concurrent PG16 repayment', $4)
             RETURNING id;`,
            [
              `22222222-2222-4222-8222-${ref.padStart(12, '0')}`,
              `idem_rep_${ref}`,
              `REP-${ref}`,
              totalPaise,
            ]
          );
          const jeId = jeRes.rows[0].id;
          await c.query(
            `INSERT INTO journal_lines (entry_id, account_code, direction, amount_paise)
             VALUES ($1, $2, 'DEBIT', $4), ($1, $3, 'CREDIT', $4);`,
            [jeId, dAcct, cAcct, totalPaise]
          );
          await c.query('COMMIT;');
          return true;
        } finally {
          await c.end();
        }
      }

      const [ok1, ok2] = await Promise.all([
        processRepaymentIndependent(250000, 33750, '90001'),
        processRepaymentIndependent(250000, 31000, '90002'),
      ]);
      assert.strictEqual(ok1 && ok2, true);

      const cCheck = new Client({ connectionString: freshDb.appUrl });
      await cCheck.connect();
      const svc = await cCheck.query<any>(
        'SELECT current_principal_outstanding_paise, total_principal_paid_paise, total_interest_paid_paise FROM loan_servicing_accounts WHERE id = 8001;'
      );
      assert.strictEqual(svc.rows[0].current_principal_outstanding_paise, '2500000');
      assert.strictEqual(svc.rows[0].total_principal_paid_paise, '500000');
      assert.strictEqual(svc.rows[0].total_interest_paid_paise, '64750');

      const gl = await cCheck.query<{ d: string; c: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_paise ELSE 0 END), 0) AS d,
           COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_paise ELSE 0 END), 0) AS c
         FROM journal_lines;`
      );
      assert.strictEqual(gl.rows[0].d, gl.rows[0].c, 'Double-entry journal must remain exactly balanced');
      assert.strictEqual(gl.rows[0].d, '564750');
      await cCheck.end();
    });

    // Scenario 7
    await test('PG16-C7: Simultaneous grievance resolution attempts serialize so exactly 1 GRO resolves ticket', async () => {
      const cInit = new Client({ connectionString: freshDb.appUrl });
      await cInit.connect();
      const tRes = await cInit.query<{ id: string }>(
        `INSERT INTO grievance_tickets (ticket_number, participant_id, category, priority, subject, description, status, resolution_due_at)
         VALUES ('GRV-CONC-01', 1001, 'OTHER', 'NORMAL', 'Race test', 'Concurrent resolution test', 'SUBMITTED', CURRENT_TIMESTAMP + INTERVAL '30 days')
         RETURNING id;`
      );
      const ticketId = tRes.rows[0].id;
      await cInit.end();

      async function resolveOnce(notes: string): Promise<boolean> {
        const c = new Client({ connectionString: freshDb.appUrl });
        await c.connect();
        try {
          await c.query('BEGIN;');
          const res = await c.query(
            `UPDATE grievance_tickets
             SET status = 'RESOLVED', resolution_summary = $1, resolved_at = CURRENT_TIMESTAMP
             WHERE id = $2 AND status <> 'RESOLVED'
             RETURNING id;`,
            [notes, ticketId]
          );
          await c.query('COMMIT;');
          return res.rows.length === 1;
        } finally {
          await c.end();
        }
      }

      const [r1, r2] = await Promise.all([resolveOnce('Resolved by GRO 1'), resolveOnce('Resolved by GRO 2')]);
      assert.strictEqual([r1, r2].filter(Boolean).length, 1, 'Exactly one GRO connection must claim resolution');
    });

    // Scenario 8
    await test('PG16-C8: Concurrent notification read-state updates complete cleanly without deadlock or corruption', async () => {
      const cInit = new Client({ connectionString: freshDb.appUrl });
      await cInit.connect();
      const nRes = await cInit.query<{ id: string }>(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read)
         VALUES (1001, 'Test Alert', 'Concurrent notification read test', 'COMPLIANCE', FALSE)
         RETURNING id;`
      );
      const notifId = nRes.rows[0].id;
      await cInit.end();

      async function markRead() {
        const c = new Client({ connectionString: freshDb.appUrl });
        await c.connect();
        try {
          await c.query(`UPDATE in_app_notifications SET is_read = TRUE WHERE id = $1;`, [notifId]);
        } finally {
          await c.end();
        }
      }

      await Promise.all([markRead(), markRead(), markRead()]);
      const cCheck = new Client({ connectionString: freshDb.appUrl });
      await cCheck.connect();
      const row = await cCheck.query<{ is_read: boolean }>('SELECT is_read FROM in_app_notifications WHERE id = $1;', [notifId]);
      assert.strictEqual(row.rows[0].is_read, true);
      await cCheck.end();
    });

    // Scenario 9
    await test('PG16-C9: Transaction rollback after partial financial failure leaves 0 orphaned journal entries or lines', async () => {
      const c = new Client({ connectionString: freshDb.appUrl });
      await c.connect();
      const beforeCount = Number((await c.query('SELECT count(*) FROM journal_entries;')).rows[0].count);
      const acctCode = (await c.query<{ account_code: string }>('SELECT account_code FROM ledger_accounts LIMIT 1;')).rows[0].account_code;

      try {
        await c.query('BEGIN;');
        const je = await c.query<{ id: string }>(
          `INSERT INTO journal_entries (transaction_uuid, idempotency_key, source_event_type, source_event_ref, description, total_amount_paise)
           VALUES ('33333333-3333-4333-8333-333333333333', 'idem_fail_tx_01', 'LOAN_DISBURSEMENT', 'FAIL-TX-01', 'Partial failure test', 100000)
           RETURNING id;`
        );
        await c.query(
          `INSERT INTO journal_lines (entry_id, account_code, direction, amount_paise)
           VALUES ($1, $2, 'DEBIT', 100000);`,
          [je.rows[0].id, acctCode]
        );
        // Simulate failure on second leg (invalid FK account_code)
        await c.query(
          `INSERT INTO journal_lines (entry_id, account_code, direction, amount_paise)
           VALUES ($1, 'INVALID_GL_9999', 'CREDIT', 100000);`,
          [je.rows[0].id]
        );
        await c.query('COMMIT;');
        assert.fail('Must not commit invalid financial leg');
      } catch {
        await c.query('ROLLBACK;');
      }

      const afterCount = Number((await c.query('SELECT count(*) FROM journal_entries;')).rows[0].count);
      assert.strictEqual(afterCount, beforeCount, 'Partial journal entry must be fully rolled back');
      const gl = await c.query<{ d: string; c: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_paise ELSE 0 END), 0) AS d,
           COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_paise ELSE 0 END), 0) AS c
         FROM journal_lines;`
      );
      assert.strictEqual(gl.rows[0].d, gl.rows[0].c);
      await c.end();
    });

    // Scenario 10
    await test('PG16-C10: Abrupt DB connection termination mid-transaction rolls back partial writes & releases advisory locks', async () => {
      const tx1 = new Client({ connectionString: freshDb.appUrl });
      const terminator = new Client({ connectionString: freshDb.superuserUrl });
      const tx2 = new Client({ connectionString: freshDb.appUrl });

      await tx1.connect();
      await terminator.connect();
      await tx2.connect();

      tx1.on('error', () => {});

      const beforeEntries = Number((await tx2.query('SELECT count(*) FROM journal_entries;')).rows[0].count);
      const pidRes = await tx1.query<{ pid: number }>('SELECT pg_backend_pid() AS pid;');
      const tx1Pid = pidRes.rows[0].pid;

      await tx1.query('BEGIN;');
      await tx1.query('SELECT pg_advisory_xact_lock(777888);');
      await tx1.query(
        `INSERT INTO journal_entries (transaction_uuid, idempotency_key, source_event_type, source_event_ref, description, total_amount_paise)
         VALUES ('44444444-4444-4444-8444-444444444444', 'idem_kill_tx_01', 'LOAN_DISBURSEMENT', 'KILL-TX-01', 'Killed connection test', 100000);`
      );

      const tryBefore = await tx2.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(777888) AS locked;');
      assert.strictEqual(tryBefore.rows[0].locked, false, 'Lock must be held by TX1 before interruption');

      await terminator.query('SELECT pg_terminate_backend($1);', [tx1Pid]);
      await new Promise((r) => setTimeout(r, 150));

      const afterEntries = Number((await tx2.query('SELECT count(*) FROM journal_entries;')).rows[0].count);
      assert.strictEqual(afterEntries, beforeEntries, 'Aborted connection must leave 0 uncommitted rows');

      const tryAfter = await tx2.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(777888) AS locked;');
      assert.strictEqual(tryAfter.rows[0].locked, true, 'Advisory lock must be released immediately after backend crash');
      await tx2.query('SELECT pg_advisory_unlock(777888);');

      try {
        await tx1.end();
      } catch {}
      await terminator.end();
      await tx2.end();
    });

    return { passed, failed, pgVersion, errors };
  } finally {
    if (ownHarness) {
      await harness.stop();
    }
  }
}

if (require.main === module) {
  runStandalonePostgres16Suite().then((res) => {
    console.log(`\nStandalone PostgreSQL 16 Suite Summary: ${res.passed} passed, ${res.failed} failed`);
    if (res.failed > 0) {
      console.error(res.errors);
      process.exit(1);
    }
  });
}
