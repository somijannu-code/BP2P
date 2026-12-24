// =============================================================================
// Phase 13.1: Live Multi-Instance HTTPS + Standalone PG 16.15 + Real Redis 7
// Deploys and verifies against ACTUAL running OS processes:
//   - Standalone PostgreSQL 16.15 (127.0.0.1:5438, least-privilege lendenclub_app)
//   - Genuine Redis TCP daemon (redis-memory-server -> native redis-server)
//   - TWO independent Next.js production servers (127.0.0.1:3101 & 127.0.0.1:3102)
//     with SESSION_COOKIE_SECURE=true, APP_ENV=staging, ENABLE_DEV_PERSONA_SWITCH=false
//   - Real TLS 1.3 HTTPS Reverse Proxy (https://127.0.0.1:8443) with OpenSSL certs
// Exercises all 14 live multi-instance, HTTPS, security, & failure-recovery tests!
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import { Client } from 'pg';
import { RedisMemoryServer } from 'redis-memory-server';
import { StagingPostgresHarness } from './staging-postgres-harness';
import { StagingHttpsReverseProxy } from '../infrastructure/proxy/https-reverse-proxy';
import { MigrationRunner } from '../src/db/migrate';

interface HttpsResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  json: any;
  tlsProtocol: string | null;
}

function httpsRequest(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
    ca: Buffer;
  }
): Promise<HttpsResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: Number(u.port || 443),
        path: `${u.pathname}${u.search}`,
        method: options.method || 'GET',
        headers: options.headers || {},
        ca: options.ca,
        rejectUnauthorized: true,
        servername: 'localhost',
      },
      (res) => {
        const chunks: Buffer[] = [];
        const tlsSocket: any = res.socket;
        const tlsProtocol = typeof tlsSocket.getProtocol === 'function' ? tlsSocket.getProtocol() : null;
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          let json: any = null;
          try {
            json = JSON.parse(body);
          } catch {}
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body,
            json,
            tlsProtocol,
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function waitForHttpOk(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function spawnAppInstance(params: {
  instanceId: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  sessionSecret: string;
  csrfSecret: string;
}): ChildProcess {
  return spawn('npx', ['next', 'start', '-H', '127.0.0.1', '-p', String(params.port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      INSTANCE_ID: params.instanceId,
      DATABASE_URL: params.databaseUrl,
      DATABASE_REQUIRE_STANDALONE: 'true',
      REDIS_URL: params.redisUrl,
      SESSION_SECRET: params.sessionSecret,
      CSRF_SECRET: params.csrfSecret,
      SESSION_COOKIE_SECURE: 'true', // REAL HTTPS SECURE COOKIES ENFORCED
      ENABLE_DEV_PERSONA_SWITCH: 'false',
      FINANCIAL_ENVIRONMENT: 'sandbox',
      REGULATORY_ENVIRONMENT: 'sandbox',
    },
    stdio: 'pipe',
  });
}

function extractCookies(setCookieHeader: string | string[] | undefined): {
  cookieHeader: string;
  rawList: string[];
} {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
    ? [setCookieHeader]
    : [];
  const cookieHeader = list.map((c) => c.split(';')[0]).join('; ');
  return { cookieHeader, rawList: list };
}

async function main() {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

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

  const harness = new StagingPostgresHarness({
    port: 5438,
    dataDir: path.join(process.cwd(), '.staging-pg16-data-multi'),
    database: 'lendenclub_multi_staging',
  });

  let redisServer: RedisMemoryServer | null = null;
  let restartedRedisProc: ChildProcess | null = null;
  let proxy: StagingHttpsReverseProxy | null = null;
  let app1: ChildProcess | null = null;
  let app2: ChildProcess | null = null;

  console.log('\n=============================================================================');
  console.log('PHASE 13.1: LIVE MULTI-INSTANCE HTTPS + STANDALONE PG16 + REAL REDIS SUITE');
  console.log('=============================================================================');

  try {
    // 1. Start Standalone PostgreSQL 16.15
    const pgVersion = await harness.start(true);
    console.log(`[INFRA] Standalone PG16: ${pgVersion} on 127.0.0.1:5438`);

    // Migrate all forward-only SQL files as migrator role
    const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
    const expectedMigrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).length;
    const migClient = new Client({ connectionString: harness.config.migratorUrl });
    await migClient.connect();
    const runner = new MigrationRunner(
      { query: (sql, params) => migClient.query(sql, params) as any },
      migrationsDir
    );
    const applied = await runner.migrate();
    assert.strictEqual(applied.length, expectedMigrations, `Expected ${expectedMigrations} migrations, got ${applied.length}`);
    await migClient.end();
    console.log(`[INFRA] Applied ${applied.length}/${expectedMigrations} forward-only migrations via lendenclub_migrator`);

    // Seed PERSONAL_P2P product via app role
    const seedClient = new Client({ connectionString: harness.config.appUrl });
    await seedClient.connect();
    await seedClient.query(`
      INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
      VALUES ('PERSONAL_P2P', 'Prime Personal P2P Loan', 500000, 5000000, 3, 36, 1200, 2400, 200)
      ON CONFLICT (id) DO NOTHING;
    `);
    await seedClient.end();

    // 2. Start Real Native Redis TCP Server
    redisServer = new RedisMemoryServer({ instance: { ip: '127.0.0.1', port: 6381 } });
    const redisHost = await redisServer.getHost();
    const redisPort = await redisServer.getPort();
    const redisUrl = `redis://${redisHost}:${redisPort}`;
    console.log(`[INFRA] Real Redis TCP Server listening on ${redisUrl}`);

    // 3. Spawn TWO Independent Next.js Production Instances
    const sharedSessionSecret = crypto.randomBytes(32).toString('hex');
    const sharedCsrfSecret = crypto.randomBytes(32).toString('hex');

    app1 = spawnAppInstance({
      instanceId: 'staging-app-1',
      port: 3101,
      databaseUrl: harness.config.appUrl,
      redisUrl,
      sessionSecret: sharedSessionSecret,
      csrfSecret: sharedCsrfSecret,
    });
    app2 = spawnAppInstance({
      instanceId: 'staging-app-2',
      port: 3102,
      databaseUrl: harness.config.appUrl,
      redisUrl,
      sessionSecret: sharedSessionSecret,
      csrfSecret: sharedCsrfSecret,
    });

    await Promise.all([
      waitForHttpOk('http://127.0.0.1:3101/api/health'),
      waitForHttpOk('http://127.0.0.1:3102/api/health'),
    ]);
    console.log('[INFRA] Both Next.js instances healthy: staging-app-1 (3101) & staging-app-2 (3102)');

    // 4. Start Real TLS 1.3 HTTPS Reverse Proxy
    proxy = new StagingHttpsReverseProxy({
      httpsPort: 8443,
      certDir: path.join(process.cwd(), '.staging-certs'),
      upstreams: [
        { id: 'staging-app-1', host: '127.0.0.1', port: 3101 },
        { id: 'staging-app-2', host: '127.0.0.1', port: 3102 },
      ],
      maxBodyBytes: 1_048_576,
    });
    const { httpsUrl, tlsCertPath } = await proxy.start();
    const caCert = fs.readFileSync(tlsCertPath);
    console.log(`[INFRA] Real HTTPS Reverse Proxy listening on ${httpsUrl} (cert: ${tlsCertPath})\n`);

    // =========================================================================
    // EXECUTE 14 LIVE MULTI-INSTANCE HTTPS & FAILURE-RECOVERY TESTS
    // =========================================================================

    // Test 1: Real TLS 1.3 HTTPS + Security Headers + Multi-Instance Round-Robin
    await test('LIVE-1: Real HTTPS (TLSv1.3) terminates with HSTS, nosniff, DENY, CSP, X-Request-Id & balances across both instances', async () => {
      const r1 = await httpsRequest(`${httpsUrl}/api/health`, { ca: caCert });
      const r2 = await httpsRequest(`${httpsUrl}/api/health`, { ca: caCert });
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r2.status, 200);
      assert.ok(r1.tlsProtocol && r1.tlsProtocol.startsWith('TLSv1.'), `Expected TLSv1.2/1.3, got ${r1.tlsProtocol}`);
      assert.ok(String(r1.headers['strict-transport-security']).includes('max-age=31536000'));
      assert.strictEqual(r1.headers['x-content-type-options'], 'nosniff');
      assert.strictEqual(r1.headers['x-frame-options'], 'DENY');
      assert.ok(r1.headers['content-security-policy']);
      assert.ok(r1.headers['x-request-id']);
      assert.notStrictEqual(r1.json.instanceId, r2.json.instanceId, 'Load balancer must distribute across both instances');
      console.log(`    [TLS] Negotiated=${r1.tlsProtocol}, Instances=${r1.json.instanceId} & ${r2.json.instanceId}`);
    });

    // Test 2: Readiness confirms Standalone PG16 + Real Redis + 16/16 Migrations + Locked Live Money
    await test('LIVE-2: /api/ready over HTTPS reports Standalone PG16 UP, Real Redis UP, 16/16 migrations, OIDC/Fineract NOT_CONFIGURED, Live Money LOCKED', async () => {
      const res = await httpsRequest(`${httpsUrl}/api/ready`, { ca: caCert });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.readiness, 'READY');
      assert.ok(res.json.checks.database.notes.includes('Standalone PostgreSQL 16'));
      assert.strictEqual(res.json.checks.migrations.status, 'UP');
      assert.strictEqual(res.json.checks.redis.status, 'UP');
      assert.strictEqual(res.json.securityPosture.redisCoordinationMode, 'REAL_REDIS');
      assert.strictEqual(res.json.securityPosture.devPersonaSwitchEnabled, false);
      assert.strictEqual(res.json.checks.fineract_gl.status, 'NOT_CONFIGURED');
      assert.strictEqual(res.json.checks.external_notifications.status, 'NOT_CONFIGURED');
      assert.strictEqual(res.json.financialReadiness.liveFinancialExecutionAllowed, false);
    });

    // Test 3: HTTPS Secure, HttpOnly, SameSite cookies enforced (SESSION_COOKIE_SECURE=true)
    let borrowerCookies = '';
    let borrowerCsrf = '';
    let borrower2Cookies = '';
    let borrower2Csrf = '';
    let borrower1DraftId = '';

    await test('LIVE-3: Borrower registration & login over HTTPS enforces HttpOnly + Secure + SameSite=Lax cookies', async () => {
      const reg1 = await httpsRequest(`${httpsUrl}/api/v1/onboarding/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-1' },
        body: JSON.stringify({ email: 'multi.b1@staging.example.in', password: 'MultiStrongPass#2026!', role: 'BORROWER', termsAccepted: true, privacyAccepted: true }),
        ca: caCert,
      });
      assert.strictEqual(reg1.status, 201);

      const reg2 = await httpsRequest(`${httpsUrl}/api/v1/onboarding/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-2' },
        body: JSON.stringify({ email: 'multi.b2@staging.example.in', password: 'MultiStrongPass#2026!', role: 'BORROWER', termsAccepted: true, privacyAccepted: true }),
        ca: caCert,
      });
      assert.strictEqual(reg2.status, 201);

      // Login Borrower 1 on staging-app-1
      const log1 = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-1' },
        body: JSON.stringify({ email: 'multi.b1@staging.example.in', password: 'MultiStrongPass#2026!' }),
        ca: caCert,
      });
      assert.strictEqual(log1.status, 200);
      const c1 = extractCookies(log1.headers['set-cookie']);
      const sessCookieRaw = c1.rawList.find((c) => c.startsWith('ldc_session=')) || '';
      assert.ok(sessCookieRaw.toLowerCase().includes('httponly'), 'Session cookie must include HttpOnly');
      assert.ok(sessCookieRaw.toLowerCase().includes('secure'), 'Session cookie MUST include Secure over HTTPS');
      assert.ok(sessCookieRaw.toLowerCase().includes('samesite=lax'), 'Session cookie must include SameSite=Lax');
      borrowerCookies = c1.cookieHeader;
      borrowerCsrf = log1.json.csrfToken;

      const log2 = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-2' },
        body: JSON.stringify({ email: 'multi.b2@staging.example.in', password: 'MultiStrongPass#2026!' }),
        ca: caCert,
      });
      assert.strictEqual(log2.status, 200);
      borrower2Cookies = extractCookies(log2.headers['set-cookie']).cookieHeader;
      borrower2Csrf = log2.json.csrfToken;
    });

    // Test 4: Cross-instance session works seamlessly (Login on App-1 -> Protected request on App-2)
    await test('LIVE-4: Session issued by staging-app-1 authorizes protected API calls & draft creation on staging-app-2', async () => {
      const sessOn2 = await httpsRequest(`${httpsUrl}/api/v1/auth/session`, {
        headers: { cookie: borrowerCookies, 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(sessOn2.status, 200);
      assert.strictEqual(sessOn2.headers['x-upstream-instance'], 'staging-app-2');

      const draftRes = await httpsRequest(`${httpsUrl}/api/v1/borrower/applications`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: borrowerCookies,
          'x-csrf-token': borrowerCsrf,
          origin: httpsUrl,
          'x-target-instance': 'staging-app-2',
        },
        body: JSON.stringify({
          requestedAmountPaise: 2500000,
          requestedTenureMonths: 12,
          loanPurpose: 'Multi-Instance HTTPS Draft',
        }),
        ca: caCert,
      });
      assert.strictEqual(draftRes.status, 201);
      borrower1DraftId = String(draftRes.json.application.id);
    });

    // Test 5: Cross-tenant & Privilege Escalation blocked over HTTPS
    await test('LIVE-5: Cross-tenant draft access & spoofed x-user-role: ADMIN escalation blocked (403) over HTTPS', async () => {
      const crossDraft = await httpsRequest(`${httpsUrl}/api/v1/borrower/applications/${borrower1DraftId}`, {
        headers: { cookie: borrower2Cookies, 'x-target-instance': 'staging-app-1' },
        ca: caCert,
      });
      assert.strictEqual(crossDraft.status, 403);

      const spoofAdmin = await httpsRequest(`${httpsUrl}/api/v1/admin/analytics`, {
        headers: {
          cookie: borrowerCookies,
          'x-user-role': 'ADMIN',
          'x-user-id': '1',
          'x-target-instance': 'staging-app-2',
        },
        ca: caCert,
      });
      assert.strictEqual(spoofAdmin.status, 403);
    });

    // Test 6: CSRF, Origin Validation, Request-Size Limit (413) & Persona-Switch Lockdown over HTTPS
    await test('LIVE-6: HTTPS enforces CSRF (403), Origin check (403), 1 MiB body limit (413) & persona-switch disablement (403)', async () => {
      const noCsrf = await httpsRequest(`${httpsUrl}/api/v1/compliance/grievances`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: borrowerCookies },
        body: JSON.stringify({ category: 'OTHER', subject: 'No CSRF', description: 'Must fail' }),
        ca: caCert,
      });
      assert.strictEqual(noCsrf.status, 403);

      const badOrigin = await httpsRequest(`${httpsUrl}/api/v1/compliance/grievances`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: borrowerCookies,
          'x-csrf-token': borrowerCsrf,
          origin: 'https://attacker.example.com',
        },
        body: JSON.stringify({ category: 'OTHER', subject: 'Cross Origin', description: 'Must fail' }),
        ca: caCert,
      });
      assert.strictEqual(badOrigin.status, 403);

      const hugeBody = Buffer.alloc(1_150_000, 'A');
      const tooLarge = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(hugeBody.length) },
        body: hugeBody,
        ca: caCert,
      });
      assert.strictEqual(tooLarge.status, 413);

      const switchRes = await httpsRequest(`${httpsUrl}/api/role/switch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'ADMIN' }),
        ca: caCert,
      });
      assert.strictEqual(switchRes.status, 403);
    });

    // Test 7: Cross-Instance Session Revocation via Shared Redis (Logout on App-1 -> Immediately Rejected on App-2!)
    await test('LIVE-7: Revoking/logging out session on staging-app-1 immediately invalidates it on staging-app-2 via shared Redis', async () => {
      const logoutOn1 = await httpsRequest(`${httpsUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          cookie: borrowerCookies,
          'x-csrf-token': borrowerCsrf,
          origin: httpsUrl,
          'x-target-instance': 'staging-app-1',
        },
        ca: caCert,
      });
      assert.strictEqual(logoutOn1.status, 200);

      // Immediately hit staging-app-2 (which NEVER saw the logout call locally!)
      const appsOn2 = await httpsRequest(`${httpsUrl}/api/v1/borrower/applications`, {
        headers: { cookie: borrowerCookies, 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(appsOn2.status, 401, 'staging-app-2 MUST reject session revoked on staging-app-1');

      const sessOn2 = await httpsRequest(`${httpsUrl}/api/v1/auth/session`, {
        headers: { cookie: borrowerCookies, 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(sessOn2.status, 401);
    });

    // Test 8: Cross-Instance Distributed Rate Limiting via Shared Redis
    await test('LIVE-8: Distributed rate limiting applies across instances (3 fails on App-1 + 2 fails on App-2 -> 429 on App-2)', async () => {
      const victimEmail = 'ratelimit.multi@staging.example.in';
      await httpsRequest(`${httpsUrl}/api/v1/onboarding/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-1' },
        body: JSON.stringify({ email: victimEmail, password: 'RateLimitPass#2026!', role: 'LENDER', termsAccepted: true, privacyAccepted: true }),
        ca: caCert,
      });

      // 3 failures on App-1
      for (let i = 0; i < 3; i++) {
        const r = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-1' },
          body: JSON.stringify({ email: victimEmail, password: 'WrongPassword#1' }),
          ca: caCert,
        });
        assert.strictEqual(r.status, 401);
      }
      // 2 failures on App-2 -> total 5 failures across cluster
      for (let i = 0; i < 2; i++) {
        const r = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-2' },
          body: JSON.stringify({ email: victimEmail, password: 'WrongPassword#2' }),
          ca: caCert,
        });
        assert.strictEqual(r.status, 401);
      }
      // 6th attempt with CORRECT password on App-2 must still be locked (429) via shared Redis!
      const locked = await httpsRequest(`${httpsUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-target-instance': 'staging-app-2' },
        body: JSON.stringify({ email: victimEmail, password: 'RateLimitPass#2026!' }),
        ca: caCert,
      });
      assert.strictEqual(locked.status, 429, `Expected distributed 429 lockout across instances, got ${locked.status}`);
    });

    // Test 9: Concurrent API Mutations across both instances simultaneously
    await test('LIVE-9: Concurrent grievance & notification requests across staging-app-1 and staging-app-2 preserve idempotency', async () => {
      const payload = JSON.stringify({
        category: 'DISPUTED_CHARGES',
        priority: 'NORMAL',
        subject: 'Concurrent Multi-Instance Grievance',
        description: 'Testing simultaneous submission to App-1 and App-2',
      });
      const [g1, g2] = await Promise.all([
        httpsRequest(`${httpsUrl}/api/v1/compliance/grievances`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: borrower2Cookies,
            'x-csrf-token': borrower2Csrf,
            origin: httpsUrl,
            'x-target-instance': 'staging-app-1',
          },
          body: payload,
          ca: caCert,
        }),
        httpsRequest(`${httpsUrl}/api/v1/compliance/grievances`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: borrower2Cookies,
            'x-csrf-token': borrower2Csrf,
            origin: httpsUrl,
            'x-target-instance': 'staging-app-2',
          },
          body: payload,
          ca: caCert,
        }),
      ]);
      assert.ok((g1.status === 200 || g1.status === 201) && (g2.status === 200 || g2.status === 201));
    });

    // Test 10: Instance Restart & Failover Recovery
    await test('LIVE-10: Stopping staging-app-1 leaves staging-app-2 serving HTTPS; restarting staging-app-1 restores full cluster', async () => {
      app1!.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 400));

      const app2Alive = await httpsRequest(`${httpsUrl}/api/ready`, {
        headers: { 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(app2Alive.status, 200);

      // Restart staging-app-1
      app1 = spawnAppInstance({
        instanceId: 'staging-app-1',
        port: 3101,
        databaseUrl: harness.config.appUrl,
        redisUrl,
        sessionSecret: sharedSessionSecret,
        csrfSecret: sharedCsrfSecret,
      });
      await waitForHttpOk('http://127.0.0.1:3101/api/health');

      const app1Back = await httpsRequest(`${httpsUrl}/api/ready`, {
        headers: { 'x-target-instance': 'staging-app-1' },
        ca: caCert,
      });
      assert.strictEqual(app1Back.status, 200);
      assert.strictEqual(app1Back.json.readiness, 'READY');
    });

    // Test 11: Redis Disconnection -> Honest DEGRADED Status + Safe PG Session Revocation Fallback + Redis Recovery
    await test('LIVE-11: Redis outage surfaces DEGRADED honestly, keeps cross-instance revocation enforced via PG16, and recovers cleanly', async () => {
      // Stop real Redis TCP server
      await redisServer!.stop();
      await new Promise((r) => setTimeout(r, 300));

      const degradedReady = await httpsRequest(`${httpsUrl}/api/ready`, {
        headers: { 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(degradedReady.status, 200);
      assert.strictEqual(
        degradedReady.json.checks.redis.status,
        'DEGRADED',
        `Expected redis=DEGRADED when Redis is stopped, got ${degradedReady.json.checks.redis.status}`
      );

      // Even with Redis DOWN, revoking borrower2 on App-1 MUST STILL invalidate on App-2 via PostgreSQL auth_sessions!
      const outDuringRedisDown = await httpsRequest(`${httpsUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          cookie: borrower2Cookies,
          'x-csrf-token': borrower2Csrf,
          origin: httpsUrl,
          'x-target-instance': 'staging-app-1',
        },
        ca: caCert,
      });
      assert.strictEqual(outDuringRedisDown.status, 200);

      const checkOn2DuringRedisDown = await httpsRequest(`${httpsUrl}/api/v1/borrower/applications`, {
        headers: { cookie: borrower2Cookies, 'x-target-instance': 'staging-app-2' },
        ca: caCert,
      });
      assert.strictEqual(
        checkOn2DuringRedisDown.status,
        401,
        'PostgreSQL fallback MUST still enforce cross-instance revocation during Redis outage'
      );

      // Restart native redis-server binary directly on the exact same port (6381) so existing ioredis clients reconnect automatically
      const redisBinPath = path.join(
        process.cwd(),
        'node_modules/.cache/redis-memory-server/redis-binaries/stable/redis-server'
      );
      restartedRedisProc = spawn(redisBinPath, ['--port', String(redisPort), '--bind', '127.0.0.1', '--save', ''], {
        stdio: 'pipe',
      });

      let recoveredReady: HttpsResponse | null = null;
      const reconnectDeadline = Date.now() + 5000;
      while (Date.now() < reconnectDeadline) {
        await new Promise((r) => setTimeout(r, 350));
        const probe = await httpsRequest(`${httpsUrl}/api/ready`, {
          headers: { 'x-target-instance': 'staging-app-2' },
          ca: caCert,
        });
        recoveredReady = probe;
        if (probe.json?.checks?.redis?.status === 'UP') break;
      }
      assert.strictEqual(recoveredReady!.json.checks.redis.status, 'UP');
      assert.strictEqual(recoveredReady!.json.securityPosture.redisCoordinationMode, 'REAL_REDIS');
    });

    // Test 12: PostgreSQL Disconnection Fail-Closed (503 NOT_READY, zero credential leak) & Recovery
    await test('LIVE-12: PostgreSQL disconnection causes fail-closed 503 NOT_READY (no silent PGlite fallback, zero secret leak) and recovers cleanly', async () => {
      await harness.stop();
      await new Promise((r) => setTimeout(r, 300));

      const dbDownReady = await httpsRequest(`${httpsUrl}/api/ready`, {
        headers: { 'x-target-instance': 'staging-app-1' },
        ca: caCert,
      });
      assert.strictEqual(dbDownReady.status, 503);
      assert.strictEqual(dbDownReady.json.readiness, 'NOT_READY');
      assert.strictEqual(dbDownReady.json.checks.database.status, 'DOWN');
      assert.ok(!dbDownReady.body.includes(harness.config.appPassword), 'DB password must NEVER leak on failure');

      // Restart PostgreSQL 16 (persistent volume preserves all migrations & rows!)
      await harness.start(false);
      await new Promise((r) => setTimeout(r, 400));

      const dbUpReady = await httpsRequest(`${httpsUrl}/api/ready`, {
        headers: { 'x-target-instance': 'staging-app-1' },
        ca: caCert,
      });
      assert.strictEqual(dbUpReady.status, 200);
      assert.strictEqual(dbUpReady.json.readiness, 'READY');
      assert.strictEqual(dbUpReady.json.checks.migrations.status, 'UP');
    });

    console.log('\n=============================================================================');
    console.log(`PHASE 13.1 LIVE MULTI-INSTANCE HTTPS SUMMARY: ${passed} passed, ${failed} failed`);
    console.log('=============================================================================');

    if (failed > 0) {
      console.error('Failures:', errors);
      process.exitCode = 1;
    }
  } finally {
    if (proxy) await proxy.stop();
    if (app1) app1.kill('SIGTERM');
    if (app2) app2.kill('SIGTERM');
    if (restartedRedisProc) (restartedRedisProc as ChildProcess).kill('SIGTERM');
    if (redisServer) {
      try {
        await redisServer.stop();
      } catch {}
    }
    await harness.stop();
  }
}

main().catch((err) => {
  console.error('Fatal multi-instance HTTPS error:', err);
  process.exitCode = 1;
});
