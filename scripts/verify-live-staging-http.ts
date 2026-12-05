// =============================================================================
// Phase 13 Live HTTP Staging Verification (Next.js Server + Standalone PG 16.15)
// Proves real HTTP middleware headers, /api/health, /api/ready (READY on PG16),
// /api/role/switch 403 lockdown, /api/state 401 guard, and real Register -> Login
// -> CSRF Rejection -> CSRF-Valid Logout -> Post-Logout 401 over TCP HTTP.
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import path from 'path';
import { spawn } from 'child_process';
import { Client } from 'pg';
import { StagingPostgresHarness } from './staging-postgres-harness';
import { MigrationRunner } from '../src/db/migrate';

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const harness = new StagingPostgresHarness({
    port: 5437,
    dataDir: path.join(process.cwd(), '.staging-pg16-data-http-verify'),
    database: 'lendenclub_http_staging',
  });

  let serverProc: ReturnType<typeof spawn> | null = null;

  try {
    const pgVersion = await harness.start(true);
    console.log(`[HTTP VERIFY] Standalone PG16 ready on 127.0.0.1:5437 (${pgVersion})`);

    // Migrate 001-015 via migrator role
    const migClient = new Client({ connectionString: harness.config.migratorUrl });
    await migClient.connect();
    const runner = new MigrationRunner(
      { query: (sql, params) => migClient.query(sql, params) as any },
      path.join(process.cwd(), 'src/db/migrations')
    );
    await runner.migrate();
    await migClient.end();

    // Launch production Next.js staging server on port 3001 connected strictly to lendenclub_app
    const port = 3001;
    const baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn('npx', ['next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_ENV: 'staging',
        DATABASE_URL: harness.config.appUrl,
        DATABASE_REQUIRE_STANDALONE: 'true',
        SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
        CSRF_SECRET: crypto.randomBytes(32).toString('hex'),
        SESSION_COOKIE_SECURE: 'false', // Plain HTTP on local loopback for verification
        ENABLE_DEV_PERSONA_SWITCH: 'false',
        FINANCIAL_ENVIRONMENT: 'sandbox',
        REGULATORY_ENVIRONMENT: 'sandbox',
      },
      stdio: 'pipe',
    });

    await waitForServer(`${baseUrl}/api/health`);
    console.log(`[HTTP VERIFY] Next.js staging server ready at ${baseUrl}`);

    // 1. Liveness & Security Headers
    const hRes = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(hRes.status, 200);
    assert.strictEqual(hRes.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(hRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(hRes.headers.get('strict-transport-security')?.includes('max-age=31536000'));
    assert.ok(hRes.headers.get('x-request-id'));
    const hJson: any = await hRes.json();
    assert.strictEqual(hJson.probe, 'liveness');
    console.log(`  ✓ Live HTTP 1: /api/health returns 200 + HSTS, nosniff, DENY, X-Request-Id (${hRes.headers.get('x-request-id')})`);

    // 2. Readiness on real standalone PostgreSQL 16
    const rRes = await fetch(`${baseUrl}/api/ready`);
    assert.strictEqual(rRes.status, 200);
    const rJson: any = await rRes.json();
    assert.strictEqual(rJson.readiness, 'READY');
    assert.ok(rJson.checks.database.notes.includes('Standalone PostgreSQL 16'));
    assert.strictEqual(rJson.checks.migrations.status, 'UP');
    assert.strictEqual(rJson.financialReadiness.liveFinancialExecutionAllowed, false);
    assert.strictEqual(rJson.securityPosture.devPersonaSwitchEnabled, false);
    console.log(`  ✓ Live HTTP 2: /api/ready returns 200 READY on Standalone PG16 (${rJson.checks.migrations.notes}), live money LOCKED`);

    // 3. Persona switch blocked
    const swRes = await fetch(`${baseUrl}/api/role/switch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'ADMIN' }),
    });
    assert.strictEqual(swRes.status, 403);
    console.log(`  ✓ Live HTTP 3: POST /api/role/switch blocked with 403 PERSONA_SWITCH_DISABLED`);

    // 4. /api/state requires auth
    const stRes = await fetch(`${baseUrl}/api/state`);
    assert.strictEqual(stRes.status, 401);
    console.log(`  ✓ Live HTTP 4: GET /api/state unauthenticated rejected with 401`);

    // 5. Full HTTP Register -> Login -> CSRF Reject -> CSRF Valid Logout -> Post-Logout 401
    const regRes = await fetch(`${baseUrl}/api/v1/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'live.http.borrower@staging.example.in',
        password: 'LiveStagingPass#2026!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.strictEqual(regRes.status, 201);

    const logRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'live.http.borrower@staging.example.in',
        password: 'LiveStagingPass#2026!',
      }),
    });
    assert.strictEqual(logRes.status, 200);
    const logJson: any = await logRes.json();
    const rawCookies = logRes.headers.getSetCookie ? logRes.headers.getSetCookie() : [logRes.headers.get('set-cookie') || ''];
    const cookieHeader = rawCookies.map((c) => c.split(';')[0]).join('; ');
    assert.ok(cookieHeader.includes('ldc_session=') && cookieHeader.includes('ldc_csrf='));

    // Logout WITHOUT CSRF header must be blocked by Edge Middleware (403)
    const noCsrfLogout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
    });
    assert.strictEqual(noCsrfLogout.status, 403);
    console.log(`  ✓ Live HTTP 5: Cookie-authenticated POST /api/v1/auth/logout without x-csrf-token blocked with 403 by middleware`);

    // Logout WITH valid CSRF header succeeds (200)
    const validLogout = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        cookie: cookieHeader,
        'x-csrf-token': logJson.csrfToken,
        origin: baseUrl,
      },
    });
    assert.strictEqual(validLogout.status, 200);

    // Post-logout session check returns 401
    const postLogoutSession = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: { cookie: cookieHeader },
    });
    assert.strictEqual(postLogoutSession.status, 401);
    console.log(`  ✓ Live HTTP 6: CSRF-valid logout returns 200 and immediately invalidates session (401 on subsequent /api/v1/auth/session)`);

    console.log('\nALL LIVE HTTP STAGING CHECKS PASSED (6/6)!');
  } finally {
    if (serverProc) {
      serverProc.kill('SIGTERM');
    }
    await harness.stop();
  }
}

main().catch((err) => {
  console.error('Live HTTP staging verification failed:', err);
  process.exitCode = 1;
});
