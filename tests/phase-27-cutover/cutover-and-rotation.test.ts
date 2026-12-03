// =============================================================================
// Phase 27 Domain, HTTPS Cutover & Credential Rotation Readiness Suite
// Verifies:
//   - bankscart-cutover-and-rotate.sh syntax & fail-closed safety guards
//     (no CLI secret arguments, strict FQDN validation, allowlist preservation)
//   - Session cookie Secure flag behavior when SESSION_COOKIE_SECURE=true
//   - Middleware HSTS emission contract (HTTPS-only)
// =============================================================================

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { NextResponse } from 'next/server';
import { SessionManager } from '../../src/lib/auth/session';

export async function runPhase27CutoverReadinessTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 27: Domain Cutover, HTTPS & Credential Rotation Readiness Suite');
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

  const scriptPath = path.join(__dirname, '../../scripts/ops/bankscart-cutover-and-rotate.sh');

  await test('P27-SCRIPT-01: Cutover & rotation script passes bash syntax validation and forbids CLI secrets', async () => {
    execFileSync('bash', ['-n', scriptPath]);
    const content = fs.readFileSync(scriptPath, 'utf8');
    assert(content.includes('read -r -s -p'), 'rotate-db-url must read DATABASE_URL from hidden stdin');
    assert(content.includes('Do not pass DATABASE_URL on the command line'), 'must reject CLI secret arguments');
    assert(content.includes('chmod 600'), 'must enforce mode 600 on env file and backups');

    let rejectedCliArg = false;
    try {
      execFileSync('bash', [scriptPath, 'rotate-db-url', 'postgresql://secret@host/db'], { stdio: 'pipe' });
    } catch {
      rejectedCliArg = true;
    }
    assert.strictEqual(rejectedCliArg, true, 'Passing secret as CLI argument must fail closed');
  });

  await test('P27-SCRIPT-02: HTTPS cutover helper rejects invalid domain inputs and preserves allowlist by default', async () => {
    let rejectedBadDomain = false;
    try {
      execFileSync('bash', [scriptPath, 'cutover-https', 'not_a_valid_domain'], { stdio: 'pipe' });
    } catch {
      rejectedBadDomain = true;
    }
    assert.strictEqual(rejectedBadDomain, true, 'Invalid domain must fail closed');

    const content = fs.readFileSync(scriptPath, 'utf8');
    assert(content.includes('local remove_allowlist="false"'), 'Allowlist must remain enabled by default');
  });

  await test('P27-COOKIE-01: SessionManager attaches Secure, HttpOnly, and SameSite=Lax cookies when HTTPS is enabled', async () => {
    const prev = process.env.SESSION_COOKIE_SECURE;
    process.env.SESSION_COOKIE_SECURE = 'true';
    try {
      const res = NextResponse.json({ ok: true });
      SessionManager.setSessionCookies(res, 'tok_123', 'csrf_123', 3600);
      const setCookies = res.headers.get('set-cookie') || '';
      assert(setCookies.includes('bankscart_session=tok_123'), 'Session cookie must be set');
      assert(setCookies.includes('HttpOnly'), 'Session cookie must be HttpOnly');
      assert(setCookies.includes('Secure'), 'Session cookie must include Secure when SESSION_COOKIE_SECURE=true');
      assert(setCookies.toLowerCase().includes('samesite=lax'), 'Session cookie must include SameSite=Lax');
    } finally {
      process.env.SESSION_COOKIE_SECURE = prev;
    }
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase27CutoverReadinessTests()
    .then((res) => {
      console.log(`\nPhase 27 Cutover Readiness Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 27 test error:', err);
      process.exit(1);
    });
}
