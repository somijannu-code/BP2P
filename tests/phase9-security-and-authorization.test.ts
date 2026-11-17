// =============================================================================
// Phase 9: Security, RBAC & Authorization Hardening Test Suite
// Verifies: Fail-closed RBAC, Tenant BOLA isolation, Maker-Checker segregation,
//           Rate limiting, and Privacy Data Protection invariants.
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { RBACGuard } from '../src/lib/auth/rbac';
import { SecurityRateLimiter } from '../src/lib/security/rate-limiter';
import { SecurityCrypto } from '../src/lib/security/crypto';
import { DocumentVaultService } from '../src/lib/security/document-vault';
import { EnvironmentSecurityValidator } from '../src/lib/security/env-validator';

export async function runSecurityAuthorizationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 9 Security, RBAC & Authorization Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function test(description: string, fn: () => void | Promise<void>) {
    try {
      const res = fn();
      if (res instanceof Promise) {
        return res
          .then(() => {
            console.log(`  ✓ ${description}`);
            passed++;
          })
          .catch((err) => {
            console.error(`  ✗ ${description}: ${err.message}`);
            failed++;
            errors.push(`${description}: ${err.message}`);
          });
      }
      console.log(`  ✓ ${description}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${description}: ${err.message}`);
      failed++;
      errors.push(`${description}: ${err.message}`);
    }
  }

  // 1. Anonymous Request Rejection
  await test('Auth 1: Unauthenticated request resolves to ANONYMOUS and is rejected on protected routes', () => {
    const req = new NextRequest('http://localhost:3000/api/v1/servicing/loans/1');
    const auth = RBACGuard.extractAuth(req);

    assert.strictEqual(auth.role, 'ANONYMOUS', 'Expected default role to be ANONYMOUS');
    assert.strictEqual(auth.isAuthenticated, false, 'Expected isAuthenticated to be false');

    assert.throws(
      () => RBACGuard.requireRole(auth, ['BORROWER', 'OPERATIONS']),
      /Authentication Required/
    );
  });

  // 2. Cross-Tenant BOLA Isolation
  await test('Auth 2: Borrower cannot access another borrower loan record (BOLA Prevention)', () => {
    const auth = {
      role: 'BORROWER' as const,
      userId: 'BOR-101',
      isAuthenticated: true,
      isOperations: false,
      isMaker: false,
      isChecker: false,
      isBorrower: true,
      isLender: false,
      isCollections: false,
      isCompliance: false,
    };

    // Accessing own loan -> Allowed
    assert.doesNotThrow(() => RBACGuard.requireBorrowerOwnership(auth, 'BOR-101'));

    // Accessing different borrower's loan -> Throws Tenant Isolation Violation
    assert.throws(
      () => RBACGuard.requireBorrowerOwnership(auth, 'BOR-999'),
      /Tenant Isolation Violation/
    );
  });

  // 3. Maker-Checker Dual Control Separation
  await test('Auth 3: Underwriting maker cannot approve or check their own evaluation (MAKER_CHECKER_SELF_APPROVAL_PROHIBITED)', () => {
    const makerId = 'USR-MAKER-001';
    const checkerIdSame = 'USR-MAKER-001';
    const checkerIdDistinct = 'USR-CHECKER-002';

    // Different individuals -> Allowed
    assert.doesNotThrow(() => RBACGuard.assertMakerCheckerSeparation(makerId, checkerIdDistinct));

    // Same individual -> Prohibited
    assert.throws(
      () => RBACGuard.assertMakerCheckerSeparation(makerId, checkerIdSame),
      /MAKER_CHECKER_SELF_APPROVAL_PROHIBITED/
    );
  });

  // 4. Collections Separation from Financial Mutation
  await test('Auth 4: Collections role is strictly prohibited from mutating financial allocations or loan balances', () => {
    const collectionsAuth = {
      role: 'COLLECTIONS' as const,
      userId: 'COL-501',
      isAuthenticated: true,
      isOperations: false,
      isMaker: false,
      isChecker: false,
      isBorrower: false,
      isLender: false,
      isCollections: true,
      isCompliance: false,
    };

    assert.throws(
      () => RBACGuard.assertFinancialMutationAllowed(collectionsAuth),
      /Fair Practices Separation Violation/
    );
  });

  // 5. Rate Limiting Protection on Authentication Endpoints
  await test('Auth 5: Rate limiter locks key after 5 consecutive failures and returns retry window', () => {
    SecurityRateLimiter.clearAll();
    const testKey = 'test_auth_rate_limit_ip';

    // 4 failed attempts -> still allowed
    for (let i = 0; i < 4; i++) {
      SecurityRateLimiter.recordFailure(testKey, { maxAttempts: 5, lockoutMs: 60000 });
      const status = SecurityRateLimiter.checkLimit(testKey, { maxAttempts: 5 });
      assert.strictEqual(status.allowed, true);
    }

    // 5th failed attempt -> locks out
    const fail5 = SecurityRateLimiter.recordFailure(testKey, { maxAttempts: 5, lockoutMs: 60000 });
    assert.strictEqual(fail5.isLocked, true);

    const checkLocked = SecurityRateLimiter.checkLimit(testKey, { maxAttempts: 5 });
    assert.strictEqual(checkLocked.allowed, false);
    assert.strictEqual(checkLocked.isLocked, true);
    assert.ok(checkLocked.resetMs > 0);
  });

  // 6. Aadhaar & PAN Masking Formats (Aadhaar Act Section 29)
  await test('Auth 6: Aadhaar numbers are masked to XXXX-XXXX-1234; PAN is masked to ABCDE****F', () => {
    const maskedAadhaar = SecurityCrypto.maskAadhaar('987654321098');
    assert.strictEqual(maskedAadhaar, 'XXXX-XXXX-1098');

    const maskedPan = SecurityCrypto.maskPan('ABCDE1234F');
    assert.strictEqual(maskedPan, 'ABCDE****F');
  });

  // 7. Document Vault KMS Limitation Honesty
  await test('Auth 7: DocumentVaultService honestly reports KMS as NOT_INTEGRATED in sandbox', () => {
    const status = DocumentVaultService.getKeyManagementStatus();
    assert.strictEqual(status.status, 'NOT_INTEGRATED');
    assert.strictEqual(status.isProductionReady, false);
    assert.ok(status.disclosureNotes.includes('NOT_INTEGRATED'));
  });

  // 8. Environment Security Startup Validator
  await test('Auth 8: EnvironmentSecurityValidator detects missing variables and weak dev keys in production mode', () => {
    const badProdEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      JWT_SECRET: 'dev_insecure_jwt_secret',
      ENCRYPTION_MASTER_KEY: 'too_short',
    };

    const result = EnvironmentSecurityValidator.validate(badProdEnv);
    assert.strictEqual(result.isValid, false);
    assert.ok(result.weakKeys.length > 0);
    assert.ok(result.missingRequired.length > 0);
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runSecurityAuthorizationTests().then(({ passed, failed }) => {
    console.log(`\nSecurity & Authorization Tests Completed: ${passed} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
  });
}
