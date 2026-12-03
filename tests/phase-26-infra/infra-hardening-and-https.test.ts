// =============================================================================
// Phase 26 Infrastructure Hardening & HTTPS Cutover Readiness Suite
// Verifies:
//   - Middleware HSTS header emitted ONLY for HTTPS (RFC 6797 §7.2 compliance)
//   - SessionManager.shouldUseSecureCookies behavior across HTTP/HTTPS profiles
//   - Nginx HTTPS domain template security directives & TLS 1.2/1.3 posture
// =============================================================================

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { NextRequest } from 'next/server';
import { middleware } from '../../src/middleware';
import { SessionManager } from '../../src/lib/auth/session';

export async function runPhase26InfraHardeningTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 26: Infrastructure Hardening & HTTPS Readiness Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}\n         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  await test('P26-HSTS-01: Middleware omits HSTS on plain HTTP and emits HSTS when x-forwarded-proto is https', async () => {
    const prevAppEnv = process.env.APP_ENV;
    process.env.APP_ENV = 'staging';
    try {
      const httpReq = new NextRequest('http://129.225.77.49/api/health', {
        headers: { 'x-forwarded-proto': 'http' },
      });
      const httpRes = middleware(httpReq);
      assert.strictEqual(
        httpRes.headers.get('Strict-Transport-Security'),
        null,
        'Plain HTTP responses must not emit Strict-Transport-Security'
      );

      const httpsReq = new NextRequest('https://staging.example.test/api/health', {
        headers: { 'x-forwarded-proto': 'https' },
      });
      const httpsRes = middleware(httpsReq);
      assert.strictEqual(
        httpsRes.headers.get('Strict-Transport-Security'),
        'max-age=31536000; includeSubDomains',
        'HTTPS responses in staging/production must emit HSTS'
      );
    } finally {
      process.env.APP_ENV = prevAppEnv;
    }
  });

  await test('P26-COOKIE-01: SessionManager.shouldUseSecureCookies honors explicit override and defaults true in staging/prod', async () => {
    assert.strictEqual(SessionManager.shouldUseSecureCookies({ APP_ENV: 'staging' } as any), true);
    assert.strictEqual(SessionManager.shouldUseSecureCookies({ APP_ENV: 'staging', SESSION_COOKIE_SECURE: 'false' } as any), false);
    assert.strictEqual(SessionManager.shouldUseSecureCookies({ APP_ENV: 'staging', SESSION_COOKIE_SECURE: 'true' } as any), true);
  });

  await test('P26-NGINX-01: HTTPS Nginx cutover template & ops-check script syntax are valid', async () => {
    const templatePath = path.join(__dirname, '../../infrastructure/nginx/bankscart-staging-https.conf.template');
    const tpl = fs.readFileSync(templatePath, 'utf8');
    assert(tpl.includes('ssl_protocols TLSv1.2 TLSv1.3;'));
    assert(tpl.includes('proxy_set_header X-Forwarded-Proto https;'));
    assert(tpl.includes('server 127.0.0.1:3000'));
    assert(tpl.includes('/.well-known/acme-challenge/'));

    const opsScript = path.join(__dirname, '../../scripts/ops/bankscart-ops-check.sh');
    execFileSync('bash', ['-n', opsScript]);
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase26InfraHardeningTests()
    .then((res) => {
      console.log(`\nPhase 26 Infra Hardening Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 26 infra test error:', err);
      process.exit(1);
    });
}
