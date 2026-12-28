// =============================================================================
// Phase 13.2: External Provider Flow, Telemetry & Wire-Protocol Verification Suite
// Runs against genuine standalone PostgreSQL 16.15 (Migrations 001-017).
// IMPORTANT CLASSIFICATION NOTICE:
//   - Database layer & telemetry persistence: REAL PostgreSQL 16.15 (`PASS`)
//   - Loopback HTTP IdP, Fineract, Email/SMS & S3 servers used to test wire flows:
//     strictly `SIMULATED` protocol fixtures (external production services remain
//     `NOT_CONFIGURED` when env vars are unset).
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { Client } from 'pg';
import { StagingPostgresHarness } from '../../scripts/staging-postgres-harness';
import { MigrationRunner } from '../../src/db/migrate';
import { PostgresConnectionManager } from '../../src/db/client';
import { ProviderStatusService, ALLOWED_PROVIDER_STATUSES, sanitizeProviderError } from '../../src/lib/infra/provider-status';
import { OidcProviderAdapter } from '../../src/lib/auth/oidc-adapter';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { FineractClient } from '../../src/lib/fineract/client';
import { FineractSyncService } from '../../src/lib/fineract/sync';
import { LedgerService } from '../../src/lib/financial/ledger';
import { NotificationProviderService } from '../../src/lib/notifications/provider';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { GET as oidcLoginGet } from '../../src/app/api/v1/auth/oidc/login/route';
import { GET as oidcCallbackGet } from '../../src/app/api/v1/auth/oidc/callback/route';
import { POST as notifWebhookPost } from '../../src/app/api/v1/notifications/webhook/route';
import { NextRequest } from 'next/server';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function startLoopbackServer(
  handler: (req: http.IncomingMessage, body: Buffer, res: http.ServerResponse) => void
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      req.on('end', () => handler(req, Buffer.concat(chunks), res));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runPhase132Suite(): Promise<{ passed: number; failed: number }> {
  const results: TestResult[] = [];
  const pgDataDir = path.join(process.cwd(), '.staging-pg16-data-p132');
  fs.rmSync(pgDataDir, { recursive: true, force: true });
  const harness = new StagingPostgresHarness({
    port: 5439,
    dataDir: pgDataDir,
    database: 'lendenclub_p132_verify',
  });

  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      results.push({ name, passed: true });
    } catch (err: any) {
      console.error(`  ✗ ${name}\n    ${err?.message || err}`);
      results.push({ name, passed: false, error: err?.message || String(err) });
    }
  };

  const savedEnv = { ...process.env };
  const tmpBackupDir = path.join(process.cwd(), '.staging-backups', 'p132-test');

  console.log('\n=======================================================================');
  console.log('PHASE 13.2: PROVIDER STATUS, OIDC, FINERACT, NOTIFICATIONS & S3 DR SUITE');
  console.log('=======================================================================');

  try {
    process.env.APP_ENV = 'staging';
    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.CSRF_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.SESSION_COOKIE_SECURE = 'true';
    process.env.ENABLE_DEV_PERSONA_SWITCH = 'false';
    process.env.DATABASE_REQUIRE_STANDALONE = 'true';
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    process.env.LIVE_ESCROW_ENABLED = 'false';

    // Clear external provider env vars initially to verify honest NOT_CONFIGURED defaults
    for (const k of [
      'OIDC_ISSUER_URL',
      'OIDC_CLIENT_ID',
      'OIDC_CLIENT_SECRET',
      'OIDC_REDIRECT_URI',
      'FINERACT_API_URL',
      'EMAIL_PROVIDER_API_URL',
      'EMAIL_PROVIDER_API_KEY',
      'SMS_PROVIDER_API_URL',
      'SMS_PROVIDER_API_KEY',
      'NOTIFICATION_WEBHOOK_SECRET',
      'BACKUP_S3_ENDPOINT',
      'BACKUP_S3_BUCKET',
      'BACKUP_S3_ACCESS_KEY_ID',
      'BACKUP_S3_SECRET_ACCESS_KEY',
      'REDIS_URL',
    ]) {
      delete process.env[k];
    }

    const pgVersion = await harness.start();
    console.log(`[PG16] Started ${pgVersion} on 127.0.0.1:5439`);
    const dbInfo = await harness.recreateDatabase('lendenclub_p132_verify');

    // Apply all forward-only migrations as dedicated migrator
    const migrationsDir = path.join(process.cwd(), 'src/db/migrations');
    const expectedMigrations = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).length;
    const migClient = new Client({ connectionString: dbInfo.migratorUrl });
    await migClient.connect();
    const runner = new MigrationRunner(
      { query: (sql, params) => migClient.query(sql, params) as any },
      migrationsDir
    );
    const applied = await runner.migrate();
    await migClient.end();
    assert.strictEqual(applied.length, expectedMigrations, `Expected ${expectedMigrations} migrations, got ${applied.length}`);

    await PostgresConnectionManager.resetInstance();
    process.env.DATABASE_URL = dbInfo.appUrl;
    const db = await PostgresConnectionManager.getClient(false);

    // -------------------------------------------------------------------------
    // 1. Authoritative 6-State Provider Connectivity Matrix & Telemetry (Real PG16)
    // -------------------------------------------------------------------------
    await test('P13.2-STATUS-1: ProviderStatusService enforces strict 6-value enum, persists PG16 telemetry, and redacts secrets', async () => {
      const providers = await ProviderStatusService.buildProviderMatrix(db);
      assert.ok(providers.length >= 10, 'Must track all infrastructure & external providers');

      for (const p of providers) {
        assert.ok(
          ALLOWED_PROVIDER_STATUSES.has(p.status),
          `Invalid status '${p.status}' for provider '${p.providerKey}'`
        );
      }

      const byKey = new Map(providers.map((p) => [p.providerKey, p]));
      assert.strictEqual(byKey.get('postgresql')?.status, 'CONNECTED_AND_VERIFIED');
      assert.ok(byKey.get('postgresql')?.lastVerifiedAt, 'PG16 must record lastVerifiedAt');
      assert.strictEqual(byKey.get('redis')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('oidc_idp')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('apache_fineract')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('email_provider')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('sms_provider')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('cloud_backup_storage')?.status, 'NOT_CONFIGURED');
      assert.strictEqual(byKey.get('escrow_trustee')?.status, 'SIMULATED');
      assert.strictEqual(byKey.get('escrow_trustee')?.liveExecutionGateLocked, true);
      assert.strictEqual(byKey.get('npci_collections')?.status, 'SIMULATED');
      assert.strictEqual(byKey.get('nesl_esign')?.status, 'SIMULATED');

      const telRows = await db.query<{ count: string }>(
        'SELECT count(*) AS count FROM provider_health_telemetry;'
      );
      assert.ok(Number(telRows.rows[0].count) >= 10, 'Telemetry must persist to PostgreSQL 16');

      const sanitized = sanitizeProviderError(
        'Failed connecting https://admin:SuperSecret123@fineract.internal/api Bearer eyJhbGciOi.secret token=abc123'
      );
      assert.ok(!sanitized!.includes('SuperSecret123'), 'URL password must be redacted');
      assert.ok(!sanitized!.includes('eyJhbGciOi.secret'), 'Bearer token must be redacted');
      assert.ok(!sanitized!.includes('abc123'), 'Inline token must be redacted');
    });

    // -------------------------------------------------------------------------
    // 2. External OIDC HTTP Route Flow (Unconfigured 503 + Loopback IdP PKCE/JWKS)
    // -------------------------------------------------------------------------
    await test('P13.2-OIDC-1: OIDC HTTP routes return 503 when unconfigured and execute full PKCE/JWKS/account-linking/replay-block against loopback IdP', async () => {
      // Unconfigured fail-closed check
      const unconfRes = await oidcLoginGet(new NextRequest('https://staging.example.in/api/v1/auth/oidc/login'));
      assert.strictEqual(unconfRes.status, 503);

      // Provision a borrower & an MFA-enabled admin in PG16
      const authService = new StagingAuthService(db);
      await authService.registerCustomer({
        email: 'oidc.borrower@example.in',
        password: 'OidcStrongPassword1!',
        role: 'BORROWER',
        mobileNumber: '9822000101',
      });
      await authService.provisionPrivilegedAccount({
        email: 'oidc.admin@example.in',
        password: 'OidcAdminPassword1!',
        role: 'ADMIN',
        enableMfa: true,
        allowBootstrap: true,
      });

      // Start loopback OIDC IdP with RSA-2048 signing key
      const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pubJwk = { ...(publicKey.export({ format: 'jwk' }) as any), kid: 'loopback-k1', use: 'sig', alg: 'RS256' };

      let lastIssuedNonce = '';
      let lastCodeChallenge = '';
      let nextSubject = 'sub_borrower_001';
      let nextEmail = 'oidc.borrower@example.in';
      let nextAmr: string[] = ['pwd'];

      const idp = await startLoopbackServer((req, body, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        res.setHeader('Content-Type', 'application/json');
        if (u.pathname === '/.well-known/openid-configuration') {
          res.end(
            JSON.stringify({
              issuer: idp.baseUrl,
              authorization_endpoint: `${idp.baseUrl}/authorize`,
              token_endpoint: `${idp.baseUrl}/token`,
              jwks_uri: `${idp.baseUrl}/jwks`,
              end_session_endpoint: `${idp.baseUrl}/logout`,
            })
          );
          return;
        }
        if (u.pathname === '/jwks') {
          res.end(JSON.stringify({ keys: [pubJwk] }));
          return;
        }
        if (u.pathname === '/token' && req.method === 'POST') {
          const form = new URLSearchParams(body.toString('utf8'));
          const verifier = form.get('code_verifier') || '';
          const computedChallenge = crypto.createHash('sha256').update(verifier).digest('base64url');
          if (computedChallenge !== lastCodeChallenge) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'PKCE challenge mismatch' }));
            return;
          }
          const now = Math.floor(Date.now() / 1000);
          const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'loopback-k1' }));
          const payload = base64UrlEncode(
            JSON.stringify({
              iss: idp.baseUrl,
              sub: nextSubject,
              aud: 'lendenclub-staging-client',
              nonce: lastIssuedNonce,
              email: nextEmail,
              email_verified: true,
              amr: nextAmr,
              iat: now,
              exp: now + 300,
            })
          );
          const sig = base64UrlEncode(crypto.sign('sha256', Buffer.from(`${header}.${payload}`), privateKey));
          res.end(
            JSON.stringify({
              id_token: `${header}.${payload}.${sig}`,
              access_token: 'loopback_access_token',
              expires_in: 300,
            })
          );
          return;
        }
        res.statusCode = 404;
        res.end('{}');
      });

      try {
        process.env.OIDC_ISSUER_URL = idp.baseUrl;
        process.env.OIDC_CLIENT_ID = 'lendenclub-staging-client';
        process.env.OIDC_CLIENT_SECRET = 'loopback-secret-only';
        process.env.OIDC_REDIRECT_URI = 'https://staging.example.in/api/v1/auth/oidc/callback';

        // Step A: Initiate PKCE login
        const initRes = await oidcLoginGet(
          new NextRequest('https://staging.example.in/api/v1/auth/oidc/login?mode=json&returnTo=/borrower')
        );
        assert.strictEqual(initRes.status, 200);
        const initJson = await initRes.json();
        const authUrl = new URL(initJson.authorizationUrl);
        lastIssuedNonce = authUrl.searchParams.get('nonce') || '';
        lastCodeChallenge = authUrl.searchParams.get('code_challenge') || '';
        const state = authUrl.searchParams.get('state') || '';
        assert.strictEqual(authUrl.searchParams.get('code_challenge_method'), 'S256');

        // Step B: Callback exchanges code + PKCE verifier, verifies RS256 JWKS, links borrower, sets Secure cookies
        const cbRes = await oidcCallbackGet(
          new NextRequest(`https://staging.example.in/api/v1/auth/oidc/callback?code=authcode_1&state=${state}`)
        );
        assert.strictEqual(cbRes.status, 200);
        const cbJson = await cbRes.json();
        assert.strictEqual(cbJson.success, true);
        assert.strictEqual(cbJson.user.email, 'oidc.borrower@example.in');
        assert.strictEqual(cbJson.user.role, 'BORROWER');
        const setCookies = cbRes.headers.getSetCookie ? cbRes.headers.getSetCookie().join('; ') : cbRes.headers.get('set-cookie') || '';
        assert.ok(setCookies.includes('ldc_session='), 'Must issue ldc_session cookie');
        assert.ok(setCookies.includes('Secure'), 'Session cookie must include Secure flag');

        // Step C: State replay MUST be rejected (400)
        const replayRes = await oidcCallbackGet(
          new NextRequest(`https://staging.example.in/api/v1/auth/oidc/callback?code=authcode_1&state=${state}`)
        );
        assert.strictEqual(replayRes.status, 400);

        // Step D: Privileged ADMIN without MFA amr claim MUST be rejected (403)
        nextSubject = 'sub_admin_001';
        nextEmail = 'oidc.admin@example.in';
        nextAmr = ['pwd']; // no MFA!
        const initAdmin = await (
          await oidcLoginGet(new NextRequest('https://staging.example.in/api/v1/auth/oidc/login?mode=json'))
        ).json();
        const adminUrl = new URL(initAdmin.authorizationUrl);
        lastIssuedNonce = adminUrl.searchParams.get('nonce') || '';
        lastCodeChallenge = adminUrl.searchParams.get('code_challenge') || '';
        const adminNoMfa = await oidcCallbackGet(
          new NextRequest(
            `https://staging.example.in/api/v1/auth/oidc/callback?code=authcode_2&state=${adminUrl.searchParams.get('state')}`
          )
        );
        assert.strictEqual(adminNoMfa.status, 403);
      } finally {
        idp.server.close();
        delete process.env.OIDC_ISSUER_URL;
        delete process.env.OIDC_CLIENT_ID;
        delete process.env.OIDC_CLIENT_SECRET;
        delete process.env.OIDC_REDIRECT_URI;
      }
    });

    // -------------------------------------------------------------------------
    // 3. Apache Fineract 10-Step Wire Protocol & Live Reconciliation (Loopback)
    // -------------------------------------------------------------------------
    await test('P13.2-FIN-1: FineractClient executes all 10 REST wire operations & detects live trial balance variance', async () => {
      let trialBalanceEscrowRupees = 50000; // ₹50,000.00 = 5,000,000 paise
      let observedTenant = '';
      let observedAuth = '';

      const finServer = await startLoopbackServer((req, _body, res) => {
        observedTenant = String(req.headers['fineract-platform-tenantid'] || '');
        observedAuth = String(req.headers['authorization'] || '');
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        res.setHeader('Content-Type', 'application/json');

        if (u.pathname.endsWith('/offices')) {
          res.end(JSON.stringify([{ id: 1, name: 'Head Office' }]));
        } else if (u.pathname.endsWith('/clients') && req.method === 'POST') {
          res.end(JSON.stringify({ clientId: 101, resourceId: 101 }));
        } else if (u.pathname.endsWith('/loanproducts') && req.method === 'POST') {
          res.end(JSON.stringify({ resourceId: 201 }));
        } else if (u.pathname.endsWith('/loanproducts') && req.method === 'GET') {
          res.end(JSON.stringify([{ id: 201, name: 'Staging P2P Personal Loan', shortName: 'P2P1' }]));
        } else if (u.pathname.endsWith('/loans') && req.method === 'POST') {
          res.end(JSON.stringify({ loanId: 301, resourceId: 301 }));
        } else if (u.pathname.includes('/loans/301/transactions') && req.method === 'POST') {
          res.end(JSON.stringify({ resourceId: 401 }));
        } else if (u.pathname.endsWith('/loans/301') && req.method === 'GET') {
          res.end(JSON.stringify({ id: 301, transactions: [{ id: 401, amount: 4500.0 }] }));
        } else if (u.pathname.endsWith('/journalentries') && req.method === 'POST') {
          res.end(JSON.stringify({ transactionId: 'L501' }));
        } else if (u.pathname.endsWith('/journalentries') && req.method === 'GET') {
          res.end(JSON.stringify({ totalFilteredRecords: 1, pageItems: [{ id: 501, amount: 50000 }] }));
        } else if (u.pathname.endsWith('/journalentries/openingbalance')) {
          res.end(
            JSON.stringify({
              assetAccountOpeningBalances: [
                { glCode: 'FIN_1010', amount: trialBalanceEscrowRupees },
              ],
            })
          );
        } else {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'not_found' }));
        }
      });

      try {
        const client = new FineractClient({
          baseUrl: `${finServer.baseUrl}/fineract-provider/api/v1`,
          tenantId: 'lendenclub_staging',
          username: 'staging_svc',
          password: 'staging_test_password',
        });

        assert.strictEqual((await client.verifyAuthentication()).success, true);
        assert.strictEqual(observedTenant, 'lendenclub_staging');
        assert.ok(observedAuth.startsWith('Basic '));
        assert.strictEqual((await client.createClient({ officeId: 1, firstname: 'Syn', lastname: 'Bor', externalId: 'B1' })).data?.clientId, 101);
        assert.strictEqual(
          (
            await client.createLoanProduct({
              name: 'P2P Staging',
              shortName: 'P2PS',
              principal: 50000,
              numberOfRepayments: 12,
              repaymentEvery: 1,
              repaymentFrequencyType: 2,
              interestRatePerPeriod: 14,
              interestRateFrequencyType: 3,
              amortizationType: 1,
              interestType: 0,
              interestCalculationPeriodType: 1,
              transactionProcessingStrategyCode: 'mifos-standard-strategy',
              accountingRule: 2,
            })
          ).data?.resourceId,
          201
        );
        assert.strictEqual((await client.getLoanProducts()).data?.length, 1);
        assert.strictEqual(
          (
            await client.createLoanAccount({
              clientId: 101,
              productId: 201,
              principal: 50000,
              loanTermFrequency: 12,
              loanTermFrequencyType: 2,
              numberOfRepayments: 12,
              repaymentEvery: 1,
              repaymentFrequencyType: 2,
              interestRatePerPeriod: 14,
              amortizationType: 1,
              interestType: 0,
              interestCalculationPeriodType: 1,
              transactionProcessingStrategyCode: 'mifos-standard-strategy',
              expectedDisbursementDate: '18 November 2026',
              submittedOnDate: '18 November 2026',
              externalId: 'L1',
            })
          ).data?.loanId,
          301
        );
        assert.strictEqual((await client.postLoanRepayment(301, { transactionDate: '18 November 2026', transactionAmount: 4500 })).data?.resourceId, 401);
        assert.strictEqual((await client.getLoanTransactions(301)).data?.transactions?.length, 1);
        assert.strictEqual(
          (
            await client.postJournalEntry({
              officeId: 1,
              transactionDate: '18 November 2026',
              comments: 'Synthetic escrow test',
              currencyCode: 'INR',
              debits: [{ glAccountId: 1, amount: 50000 }],
              credits: [{ glAccountId: 2, amount: 50000 }],
            })
          ).data?.transactionId,
          'L501'
        );
        assert.strictEqual((await client.getJournalEntries({ limit: 5 })).data?.totalFilteredRecords, 1);

        // Seed internal GL mapping + balanced ₹50,000 ledger entry on PG16
        await db.query(`
          INSERT INTO ledger_accounts (account_code, account_name, account_type)
          VALUES
            ('1010_ESCROW_POOL', 'Escrow 1 Lender Pool', 'ASSET'),
            ('2010_LENDER_FLOAT', 'Lender Unallocated Liability', 'LIABILITY')
          ON CONFLICT (account_code) DO NOTHING;
        `);
        await db.query(`
          INSERT INTO fineract_gl_mappings (app_account_code, account_name, account_type, fineract_gl_id, fineract_gl_code)
          VALUES ('1010_ESCROW_POOL', 'Escrow 1 Lender Pool', 'ASSET', 1010, 'FIN_1010')
          ON CONFLICT (app_account_code) DO NOTHING;
        `);
        await LedgerService.postJournalEntry(
          {
            transactionUuid: crypto.randomUUID(),
            idempotencyKey: 'idem_p132_fin_test_001',
            sourceEventType: 'LENDER_ESCROW_DEPOSIT',
            sourceEventRef: 'P132_FIN_TEST',
            description: 'Synthetic ₹50,000 escrow deposit for Fineract trial balance test',
            lines: [
              { accountCode: '1010_ESCROW_POOL', direction: 'DEBIT', amountPaise: 5_000_000n },
              { accountCode: '2010_LENDER_FLOAT', direction: 'CREDIT', amountPaise: 5_000_000n },
            ],
          },
          db
        );

        // Live match check (₹50,000 == ₹50,000)
        const sync = new FineractSyncService(client);
        const matchReport = await sync.compareTrialBalance(db);
        assert.strictEqual(matchReport.mode, 'LIVE_FINERACT');
        assert.strictEqual(matchReport.allAccountsMatch, true);
        assert.strictEqual(matchReport.exceptionsRaised, 0);

        // Live mismatch check (₹49,000 vs ₹50,000 -> ₹1,000 variance exception!)
        trialBalanceEscrowRupees = 49000;
        const mismatchReport = await sync.compareTrialBalance(db);
        assert.strictEqual(mismatchReport.mode, 'LIVE_FINERACT');
        assert.strictEqual(mismatchReport.allAccountsMatch, false);
        assert.strictEqual(mismatchReport.exceptionsRaised, 1);

        const discRows = await db.query<any>(
          `SELECT status, reconciled_by FROM escrow_reconciliation_batches WHERE reconciled_by = 'FINERACT_GL_RECON';`
        );
        assert.strictEqual(discRows.rows.length, 1, 'GL discrepancy must persist in escrow_reconciliation_batches');
        assert.strictEqual(discRows.rows[0].status, 'DISCREPANCY_FLAGGED');
      } finally {
        finServer.server.close();
      }
    });

    // -------------------------------------------------------------------------
    // 4. External Notifications: Retry, Deduplication, Rate Limit & Signed Callback
    // -------------------------------------------------------------------------
    await test('P13.2-NTF-1: Notifications enforce retry/backoff, idempotency dedupe, OTP rate-limit, masked logs, & HMAC callback webhook', async () => {
      NotificationProviderService.resetLocalRateLimiter();
      let emailCalls = 0;
      let smsCalls = 0;

      const gateway = await startLoopbackServer((req, body, res) => {
        const parsed = JSON.parse(body.toString('utf8'));
        res.setHeader('Content-Type', 'application/json');
        if (parsed.channel === 'EMAIL') {
          emailCalls++;
          if (emailCalls === 1) {
            res.statusCode = 503;
            res.end(JSON.stringify({ error: 'transient_error' }));
            return;
          }
          res.end(JSON.stringify({ id: 'ext_email_msg_001' }));
          return;
        }
        smsCalls++;
        res.end(JSON.stringify({ id: `ext_sms_msg_${smsCalls}` }));
      });

      try {
        process.env.EMAIL_PROVIDER_NAME = 'loopback_email';
        process.env.EMAIL_PROVIDER_API_URL = `${gateway.baseUrl}/send`;
        process.env.EMAIL_PROVIDER_API_KEY = 'loopback-email-key';
        process.env.SMS_PROVIDER_NAME = 'loopback_sms';
        process.env.SMS_PROVIDER_API_URL = `${gateway.baseUrl}/send`;
        process.env.SMS_PROVIDER_API_KEY = 'loopback-sms-key';
        // Phase 100: a text is sent only with its DLT registration.
        process.env.SMS_DLT_ENTITY_ID = '1101234567890123456';
        process.env.SMS_SENDER_ID = 'BNKCRT';
        process.env.SMS_DLT_TEMPLATES = 'LOGIN_OTP.en=1107000000000000001';
        process.env.NOTIFICATION_WEBHOOK_SECRET = 'p132_webhook_hmac_secret';

        const svc = new NotificationProviderService(db);

        // Retry on transient 503 -> succeeds on attempt 2
        const first = await svc.send({
          channel: 'EMAIL',
          recipient: 'staging.test@example.in',
          templateCode: 'LOAN_APPROVED',
          subject: 'Synthetic Test',
          bodyText: 'Synthetic staging email body',
          idempotencyKey: 'idem_email_001',
        });
        assert.strictEqual(first.status, 'DELIVERED');
        assert.strictEqual(first.attempts, 2);
        assert.strictEqual(first.providerMessageId, 'ext_email_msg_001');

        // Idempotency deduplication -> MUST NOT call external gateway again
        const dup = await svc.send({
          channel: 'EMAIL',
          recipient: 'staging.test@example.in',
          templateCode: 'LOAN_APPROVED',
          subject: 'Synthetic Test',
          bodyText: 'Synthetic staging email body',
          idempotencyKey: 'idem_email_001',
        });
        assert.strictEqual(dup.deduplicated, true);
        assert.strictEqual(dup.deliveryUuid, first.deliveryUuid);
        assert.strictEqual(emailCalls, 2, 'Deduplicated send must not invoke HTTP gateway');

        // Per-recipient OTP rate limiting (5 allowed, 6th returns RATE_LIMITED)
        for (let i = 1; i <= 5; i++) {
          const r = await svc.send({
            channel: 'OTP_SMS',
            recipient: '+919820001234',
            templateCode: 'LOGIN_OTP',
            bodyText: `Your OTP is 49281${i}`,
            containsOtp: true,
          });
          assert.strictEqual(r.status, 'DELIVERED');
        }
        const sixth = await svc.send({
          channel: 'OTP_SMS',
          recipient: '+919820001234',
          templateCode: 'LOGIN_OTP',
          bodyText: 'Your OTP is 999999',
          containsOtp: true,
        });
        assert.strictEqual(sixth.status, 'RATE_LIMITED');

        // Verify zero raw OTPs or unmasked phones persisted in PG16
        const dbLogs = await db.query<any>(
          `SELECT recipient_masked, failure_reason FROM notification_delivery_logs;`
        );
        const dump = JSON.stringify(dbLogs.rows);
        assert.ok(!dump.includes('492811'), 'Raw OTP must never appear in database logs');
        assert.ok(!dump.includes('9820001234'), 'Raw phone must be masked');
        assert.ok(dump.includes('******1234'), 'Masked phone format expected');

        // Signed Delivery-Status Callback Webhook: reject bad signature & stale timestamp, accept valid HMAC
        const cbBody = JSON.stringify({ providerMessageId: 'ext_email_msg_001', status: 'DELIVERED' });
        const nowSec = Math.floor(Date.now() / 1000);

        const forgedRes = await notifWebhookPost(
          new NextRequest('https://staging.example.in/api/v1/notifications/webhook', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-notification-timestamp': String(nowSec),
              'x-notification-signature': 'deadbeef',
            },
            body: cbBody,
          })
        );
        assert.strictEqual(forgedRes.status, 401);

        const staleTs = nowSec - 600;
        const staleRes = await notifWebhookPost(
          new NextRequest('https://staging.example.in/api/v1/notifications/webhook', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-notification-timestamp': String(staleTs),
              'x-notification-signature': NotificationProviderService.signDeliveryCallback(
                cbBody,
                staleTs,
                process.env.NOTIFICATION_WEBHOOK_SECRET!
              ),
            },
            body: cbBody,
          })
        );
        assert.strictEqual(staleRes.status, 401);

        const validRes = await notifWebhookPost(
          new NextRequest('https://staging.example.in/api/v1/notifications/webhook', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-notification-timestamp': String(nowSec),
              'x-notification-signature': NotificationProviderService.signDeliveryCallback(
                cbBody,
                nowSec,
                process.env.NOTIFICATION_WEBHOOK_SECRET!
              ),
            },
            body: cbBody,
          })
        );
        assert.strictEqual(validRes.status, 200);

        const updatedLog = await db.query<any>(
          `SELECT callback_status, callback_received_at FROM notification_delivery_logs WHERE provider_message_id = 'ext_email_msg_001';`
        );
        assert.strictEqual(updatedLog.rows[0].callback_status, 'DELIVERED');
        assert.ok(updatedLog.rows[0].callback_received_at);
      } finally {
        gateway.server.close();
        delete process.env.EMAIL_PROVIDER_API_URL;
        delete process.env.EMAIL_PROVIDER_API_KEY;
        delete process.env.SMS_PROVIDER_API_URL;
        delete process.env.SMS_PROVIDER_API_KEY;
        for (const k of ['SMS_DLT_ENTITY_ID', 'SMS_SENDER_ID', 'SMS_DLT_TEMPLATES']) delete process.env[k];
        delete process.env.NOTIFICATION_WEBHOOK_SECRET;
      }
    });

    // -------------------------------------------------------------------------
    // 5. Encrypted Cloud Backup Storage (AES-256-GCM + AWS SigV4 S3 Loopback)
    // -------------------------------------------------------------------------
    await test('P13.2-S3-1: CloudBackupService encrypts (0600), signs AWS SigV4 PUT/GET, verifies SHA-256 & dispatches failure alerts', async () => {
      assert.strictEqual(CloudBackupService.getStatus().status, 'NOT_CONFIGURED');

      const storedObjects = new Map<string, Buffer>();
      let sawSigV4 = false;
      let sawSseAes256 = false;
      let alertReceived = false;

      const s3Loopback = await startLoopbackServer((req, body, res) => {
        if (req.url === '/alert' && req.method === 'POST') {
          alertReceived = true;
          res.statusCode = 200;
          res.end('ok');
          return;
        }
        const auth = String(req.headers['authorization'] || '');
        if (auth.startsWith('AWS4-HMAC-SHA256 ')) sawSigV4 = true;
        if (req.headers['x-amz-server-side-encryption'] === 'AES256') sawSseAes256 = true;

        if (req.method === 'PUT') {
          storedObjects.set(req.url || '', body);
          res.statusCode = 200;
          res.end();
        } else if (req.method === 'GET') {
          const obj = storedObjects.get(req.url || '');
          if (!obj) {
            res.statusCode = 404;
            res.end();
            return;
          }
          res.statusCode = 200;
          res.end(obj);
        } else {
          res.statusCode = 405;
          res.end();
        }
      });

      try {
        const key32 = crypto.randomBytes(32);
        const plaintext = Buffer.from('-- Synthetic PG16 Logical Dump\nSELECT 1;\n', 'utf8');
        const artifact = CloudBackupService.writeEncryptedBackupFile({
          outputDir: tmpBackupDir,
          fileName: 'staging-p132-test.sql.enc',
          plaintext,
          key32,
          retentionDays: 30,
        });

        const mode = fs.statSync(artifact.filePath).mode & 0o777;
        assert.strictEqual(mode, 0o600, `Expected 0600 permissions, got ${mode.toString(8)}`);

        const cfg = {
          endpoint: s3Loopback.baseUrl,
          region: 'ap-south-1',
          bucket: 'lendenclub-staging-backups',
          prefix: 'lendenclub/staging/pg16',
          accessKeyId: 'AKIA_TEST_LOOPBACK',
          secretAccessKey: 'SECRET_TEST_LOOPBACK',
          retentionDays: 30,
          alertWebhookUrl: `${s3Loopback.baseUrl}/alert`,
        };

        const putRes = await CloudBackupService.uploadToCloudStorage(artifact, cfg);
        assert.strictEqual(putRes.success, true);
        assert.strictEqual(sawSigV4, true, 'Upload must sign request with AWS4-HMAC-SHA256');
        assert.strictEqual(sawSseAes256, true, 'Upload must request SSE AES256');

        const downloaded = await CloudBackupService.downloadFromCloudStorage(
          artifact.objectKey,
          artifact.ciphertextSha256,
          cfg
        );
        const decrypted = CloudBackupService.decryptPayload(downloaded, key32);
        assert.strictEqual(decrypted.toString('utf8'), plaintext.toString('utf8'));

        process.env.BACKUP_ALERT_WEBHOOK_URL = `${s3Loopback.baseUrl}/alert`;
        const alertRes = await CloudBackupService.sendFailureAlert({
          stage: 'RESTORE_VERIFY_TEST',
          errorSummary: 'Synthetic fault injection test',
        });
        assert.strictEqual(alertRes.delivered, true);
        assert.strictEqual(alertReceived, true);
      } finally {
        s3Loopback.server.close();
        delete process.env.BACKUP_ALERT_WEBHOOK_URL;
        fs.rmSync(tmpBackupDir, { recursive: true, force: true });
      }
    });
  } finally {
    await PostgresConnectionManager.resetInstance();
    await harness.stop();
    fs.rmSync(pgDataDir, { recursive: true, force: true });
    Object.assign(process.env, savedEnv);
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log('\n=======================================================================');
  console.log(`PHASE 13.2 VERIFICATION SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('=======================================================================');
  return { passed, failed };
}

runPhase132Suite()
  .then((res) => {
    if (res.failed > 0) process.exit(1);
  })
  .catch((err) => {
    console.error('Fatal error running Phase 13.2 suite:', err);
    process.exit(1);
  });
