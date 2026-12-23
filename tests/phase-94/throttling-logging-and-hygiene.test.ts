// =============================================================================
// Phase 94: Route-level customer mutation throttling, CSRF parity & logging hygiene.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { THROTTLE_RULES } from '../../src/lib/security/request-throttle';
import { BorrowerAuthHelper } from '../../src/lib/borrower/borrower-auth';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase94HardeningHygieneTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 94: Customer mutation throttling, CSRF parity & logging hygiene');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = (name: string, fn: () => boolean) => {
    try {
      if (fn()) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P94 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P94 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  check('P94-01 THROTTLE_RULES defines bounded limits for customer mutations', () => {
    return (
      THROTTLE_RULES.grievanceWrite.max > 0 &&
      THROTTLE_RULES.grievanceReply.max > 0 &&
      THROTTLE_RULES.privacyRequest.max > 0 &&
      THROTTLE_RULES.documentUpload.max > 0 &&
      THROTTLE_RULES.profileUpdate.max > 0 &&
      THROTTLE_RULES.paymentAction.max > 0
    );
  });

  check('P94-02 all 8 customer mutation routes apply route-level throttle and cookie CSRF', () => {
    const routes: Array<[string, string]> = [
      ['src/app/api/v1/compliance/grievances/[id]/messages/route.ts', 'THROTTLE_RULES.grievanceReply'],
      ['src/app/api/v1/privacy/requests/route.ts', 'THROTTLE_RULES.privacyRequest'],
      ['src/app/api/v1/borrower/documents/route.ts', 'THROTTLE_RULES.documentUpload'],
      ['src/app/api/v1/lender/documents/route.ts', 'THROTTLE_RULES.documentUpload'],
      ['src/app/api/v1/borrower/profile/route.ts', 'THROTTLE_RULES.profileUpdate'],
      ['src/app/api/v1/lender/profile/route.ts', 'THROTTLE_RULES.profileUpdate'],
      ['src/app/api/v1/borrower/repayments/pay/route.ts', 'THROTTLE_RULES.paymentAction'],
      ['src/app/api/v1/lender/payins/[id]/pay/route.ts', 'THROTTLE_RULES.paymentAction'],
    ];
    return routes.every(([file, rule]) => {
      const src = read(file);
      return src.includes('throttle(req, ' + rule) && src.includes('RBACGuard.requireCsrfForCookieMutation(');
    });
  });

  check('P94-03 BorrowerAuthHelper.handleError maps CSRF_ failures to HTTP 403', () => {
    const res = BorrowerAuthHelper.handleError(new Error('CSRF_VALIDATION_FAILED: Invalid token.'));
    return res.status === 403;
  });

  check('P94-04 repayment-service and VerificationDashboard drop raw console.error', () => {
    const repay = read('src/lib/servicing/repayment-service.ts');
    const ver = read('src/components/onboarding/VerificationDashboard.tsx');
    return !repay.includes('console.error(') && repay.includes('StructuredLogger.error(') && !ver.includes('console.error(');
  });

  check('P94-05 grievances/[id]/messages routes CSRF errors to RBACGuard.handleAuthError', () => {
    const src = read('src/app/api/v1/compliance/grievances/[id]/messages/route.ts');
    return src.includes("msg.includes('CSRF_')") && src.includes('RBACGuard.handleAuthError(err)');
  });

  console.log(`\nPhase 94 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
