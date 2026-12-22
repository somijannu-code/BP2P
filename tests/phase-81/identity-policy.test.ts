// Phase 81: face-match threshold is a draft identity policy setting (provisional 60), and a below-
// threshold or non-matching face always goes to staff review rather than auto-verification.
import * as fs from 'fs';
import * as path from 'path';
import { IdentityVerificationService, IDENTITY_POLICY } from '../../src/lib/kyc/identity/identity-verification-service';
import { IDENTITY_POLICY_STATUS, IDENTITY_POLICY_VERSION } from '../../src/lib/kyc/identity/identity-policy';

export async function runPhase81IdentityPolicyTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log(' Phase 81: identity policy (face-match threshold)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`${name}: ${JSON.stringify(detail ?? '')}`); console.log(`  ✗ ${name}`); }
  };
  const pan: any = { status: 'VALID', nameOnPan: 'Asha Verma', panStatus: 'OPERATIVE', holderType: 'INDIVIDUAL', aadhaarLinked: true };
  const aadhaar: any = { status: 'RETRIEVED', issuedViaDigiLocker: true, fullName: 'Asha Verma', dateOfBirth: '1990-01-01' };
  const faceCheck = (face: any) =>
    IdentityVerificationService.evaluateChecks(pan, aadhaar, face, false).find((c) => c.id === 'FACE_MATCH');

  check('81.1 the threshold is a labelled draft policy value', IDENTITY_POLICY_STATUS === 'DRAFT_PENDING_BOARD_APPROVAL'
    && /DRAFT/.test(IDENTITY_POLICY_VERSION) && IDENTITY_POLICY.FACE_MATCH_MIN_SCORE === 60);
  check('81.2 match + liveness + score at the minimum passes', faceCheck({ status: 'MATCHED', score: 60, livenessPassed: true })?.outcome === 'PASS');
  const below = faceCheck({ status: 'MATCHED', score: 59, livenessPassed: true });
  check('81.3 one point below the minimum goes to review as FACE_MISMATCH', below?.outcome === 'FAIL' && below?.reasonCode === 'FACE_MISMATCH', below);
  check('81.4 a high score without liveness still goes to review', faceCheck({ status: 'MATCHED', score: 95, livenessPassed: false })?.outcome === 'FAIL');
  check('81.5 the staff detail shows the score and the policy minimum', /score 59 \(minimum 60\)/.test(String(below?.detail)));
  const src = fs.readFileSync(path.join(__dirname, '../../src/lib/kyc/identity/identity-verification-service.ts'), 'utf8');
  check('81.6 no hard-coded face threshold left in the decision engine', !/FACE_MATCH_MIN_SCORE:\s*\d+/.test(src));
  return { passed, failed: errors.length, errors };
}
