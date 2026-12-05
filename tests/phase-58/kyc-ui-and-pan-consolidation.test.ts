// =============================================================================
// Phase 58.6: KYC UI (DigiLocker consent + live photo), DPDP consent gate,
// PMLA tipping-off safety, PAN-check consolidation, onboarding routes.
// =============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { IdentityVerificationService } from '../../src/lib/kyc/identity/identity-verification-service';
import { ParticipantEligibilityService } from '../../src/lib/compliance/eligibility/service';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { SessionManager } from '../../src/lib/auth/session';
import { customerReasonText } from '../../src/components/onboarding/KycOutcomePanel';
import { POST as lenderOnboardingPOST } from '../../src/app/api/v1/onboarding/lender/route';
import { POST as borrowerOnboardingPOST } from '../../src/app/api/v1/onboarding/borrower/route';
import { trackedTestToken } from '../helpers/tracked-session';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function randomIndividualPan(): string {
  const L = 'ABCDEFGHJKLMNQRTUVWY';
  const b = crypto.randomBytes(8);
  return `${L[b[0] % L.length]}${L[b[1] % L.length]}${L[b[2] % L.length]}P${L[b[3] % L.length]}${String(1000 + (b.readUInt16BE(4) % 9000))}${L[b[6] % L.length]}`;
}

export async function runPhase58KycUiAndPanConsolidationTests(): Promise<SuiteResult> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] ${label}`);
    } else {
      failed++;
      errors.push(label);
      console.error(`  [FAIL] ${label}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 58.6: KYC UI, DPDP Consent Gate, Tipping-off Safety & PAN Consolidation');
  console.log('=============================================================================\n');

  // --- A. Customer-facing reason text never discloses AML screening (PMLA tipping-off) ----------
  const generic = customerReasonText('SANCTIONS_POTENTIAL_MATCH');
  assert(!/sanction|pep|politic|watch/i.test(generic), '58.6A sanctions hit shown only as a generic compliance check');
  assert(customerReasonText('PEP_CONFIRMED_MATCH') === generic && customerReasonText('EDD_REQUIRED') === generic, '58.6A PEP and EDD codes are not disclosed either');
  assert(customerReasonText('DOB_MISMATCH').includes('date'), '58.6A identity reasons are explained in plain language');
  assert(customerReasonText('SOMETHING_UNKNOWN') === generic, '58.6A unknown codes fall back to the generic message');

  // --- B. Wizards: no hard-coded participant, no fabricated data, no pre-ticked consent ------------
  const lw = read('src/components/onboarding/LenderOnboardingWizard.tsx');
  const bw = read('src/components/onboarding/BorrowerOnboardingWizard.tsx');
  for (const [name, src] of [['lender', lw], ['borrower', bw]] as const) {
    assert(!/participantId:\s*\d+/.test(src), `58.6B ${name} wizard no longer sends a hard-coded participantId`);
    assert(!/[A-Z]{5}[0-9]{4}[A-Z]'/.test(src), `58.6B ${name} wizard has no pre-filled PAN`);
    assert(/aadhaarConsent: identity\.aadhaarConsent/.test(src) && /livePhotoCaptureRef: identity\.livePhotoCaptureRef/.test(src), `58.6B ${name} wizard sends DigiLocker consent and live photo reference`);
    assert(/consentsAccepted:/.test(src), `58.6B ${name} wizard sends explicit consent acceptance`);
    assert(/useState<IdentityVerificationValue>\(\{ aadhaarConsent: false \}\)/.test(src), `58.6B ${name} Aadhaar consent starts unticked (voluntary)`);
    assert(/<KycOutcomePanel outcome=\{result\}/.test(src), `58.6B ${name} wizard shows the true KYC outcome`);
    assert(!/wallet/i.test(src), `58.6B ${name} wizard does not describe a customer wallet`);
  }
  assert(!/(TERMS|PRIVACY|KYC|PAN|BANK|BUREAU|LISTING): true/.test(bw), '58.6B borrower consents are not pre-ticked (DPDP)');
  assert(!bw.includes('2026-0884') && !bw.includes("get('step')"), '58.6B borrower wizard no longer fabricates a VERIFIED result from ?step=');
  assert(!/matchStatus|riskCategory|riskScore/.test(bw), '58.6B borrower wizard does not show screening results or risk tier to the customer');
  assert(/disabled=\{!allConsentsGiven\}/.test(bw) && /!allConsentsGiven/.test(lw), '58.6B submit is disabled until all required consents are given');

  // --- C. Server refuses onboarding without explicit consent (real route handlers) ----------------
  for (const [name, handler, role] of [
    ['lender', lenderOnboardingPOST, 'LENDER'],
    ['borrower', borrowerOnboardingPOST, 'BORROWER'],
  ] as const) {
    const token = await trackedTestToken('424242', role as any, 600);
    const mk = (body: Record<string, unknown>) =>
      new NextRequest(`http://localhost:3000/api/v1/onboarding/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `bankscart_session=${token}` },
        body: JSON.stringify(body),
      });
    const r1: Response = await (handler as any)(mk({ pan: randomIndividualPan() }));
    const j1: any = await r1.json();
    assert(r1.status === 400 && j1.code === 'CONSENT_REQUIRED', `58.6C ${name} onboarding without consentsAccepted → 400 CONSENT_REQUIRED`);
    const r2: Response = await (handler as any)(mk({ pan: randomIndividualPan(), consentsAccepted: 'true' }));
    assert(r2.status === 400, `58.6C ${name} onboarding with non-boolean consent value is refused`);
    const anon: Response = await (handler as any)(
      new NextRequest(`http://localhost:3000/api/v1/onboarding/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ consentsAccepted: true }),
      })
    );
    assert(anon.status === 401 || anon.status === 403, `58.6C ${name} onboarding still requires a session (got ${anon.status})`);
  }
  const lr = read('src/app/api/v1/onboarding/lender/route.ts');
  assert(lr.indexOf("body.consentsAccepted !== true") < lr.indexOf('completeLenderOnboarding('), '58.6C consent gate runs before any onboarding work');

  // --- D. Onboarding pages exist inside the portals; links fixed ----------------------------------
  assert(fs.existsSync(path.join(ROOT, 'src/app/lender/onboarding/page.tsx')), '58.6D /lender/onboarding page exists (inside lender portal guard)');
  assert(fs.existsSync(path.join(ROOT, 'src/app/borrower/onboarding/page.tsx')), '58.6D /borrower/onboarding page exists (inside borrower portal guard)');
  assert(read('src/app/lender/kyc/page.tsx').includes('href="/lender/onboarding"'), '58.6D lender KYC page links to the real onboarding route (was a 404)');
  assert(read('src/app/borrower/kyc/page.tsx').includes('href="/borrower/onboarding"'), '58.6D borrower KYC page links to onboarding');

  // --- D2. Review findings: camera permission scoped to onboarding pages; stream attached after render ----
  const { middleware } = await import('../../src/middleware');
  const pp = (u: string) =>
    middleware(new NextRequest(u, { headers: { cookie: 'bankscart_session=opaque' } })).headers.get('permissions-policy') || '';
  assert(pp('http://localhost:3000/lender/onboarding').includes('camera=(self)'), '58.6D2 camera allowed (self) on /lender/onboarding');
  assert(pp('http://localhost:3000/borrower/onboarding').includes('camera=(self)'), '58.6D2 camera allowed (self) on /borrower/onboarding');
  assert(pp('http://localhost:3000/lender').includes('camera=()') && pp('http://localhost:3000/').includes('camera=()'), '58.6D2 camera stays blocked on every other page');
  const ivs = read('src/components/onboarding/IdentityVerificationStep.tsx');
  assert(!ivs.includes('requestAnimationFrame') && /useEffect\(\(\) => \{\s*const video = videoRef\.current;/.test(ivs), '58.6D2 camera stream is attached in an effect after the video element renders');
  assert(/disabled=\{!canAdvance\}/.test(bw.replace(/\s+/g, ' ')) || bw.includes('disabled={!canAdvance}'), '58.6D2 borrower wizard validates required fields before Next');

  // --- E. PAN check consolidation: identity decision writes the PAN verification case ----------------
  const db = await PostgresConnectionManager.getClient(true);
  const mkUser = async (role: 'LENDER' | 'BORROWER') => {
    const tag = crypto.randomBytes(4).toString('hex');
    const p = await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), $1, $2, $3, 'PENDING_VERIFICATION') RETURNING id;`,
      [role === 'LENDER' ? 'INDIVIDUAL_LENDER' : 'BORROWER', `8${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p586.${tag}@sandbox.test`]
    );
    const pid = Number(p.rows[0].id);
    const a = await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id)
       VALUES ($1, 'x', 'y', $2, $3) RETURNING id;`,
      [`auth.p586.${tag}@sandbox.test`, role, pid]
    );
    return { pid, authUserId: Number(a.rows[0].id) };
  };

  const u1 = await mkUser('LENDER');
  const out1 = await IdentityVerificationService.verifyAndRecord(
    { participantId: u1.pid, pan: randomIndividualPan(), aadhaarConsent: true, livePhotoCaptureRef: 'LIVE-TEST-1' },
    db
  );
  const case1 = (await db.query(`SELECT status, is_simulated, provider_name, input_identifier_masked, participant_id FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN';`, [u1.authUserId])).rows[0];
  assert(out1.panVerificationCaseStatus === 'VERIFIED' && case1?.status === 'VERIFIED', '58.6E identity check records a VERIFIED PAN verification case');
  assert(case1?.is_simulated === true && case1?.provider_name === 'IDENTITY_SERVICE_SANDBOX', '58.6E PAN case is labelled sandbox-simulated');
  assert(/^[A-Z]{5}\*{4}[A-Z]$/.test(case1?.input_identifier_masked || ''), '58.6E PAN case stores the masked PAN only');
  const elig = await ParticipantEligibilityService.evaluateLenderEligibility(BigInt(u1.pid), 'GENERAL_ELIGIBILITY', 0n, db as any);
  assert(!elig.blockers.some((b) => /PAN verification status/i.test(b)), `58.6E eligibility no longer reports PAN verification MISSING (blockers: ${elig.blockers.join(' | ') || 'none'})`);

  const u2 = await mkUser('BORROWER');
  await db.query('DELETE FROM identity_records WHERE pan_blind_index = $1;', [SecurityCrypto.generateBlindIndex('SBXPZ0004Z')]);
  const out2 = await IdentityVerificationService.verifyAndRecord(
    { participantId: u2.pid, pan: 'SBXPZ0004Z', aadhaarConsent: true, livePhotoCaptureRef: 'LIVE-TEST-2' },
    db
  );
  const case2 = (await db.query(`SELECT status, error_code FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN';`, [u2.authUserId])).rows[0];
  assert(out2.panVerificationCaseStatus === 'FAILED' && case2?.status === 'FAILED' && case2?.error_code === 'PAN_INOPERATIVE', '58.6E inoperative PAN records a FAILED PAN case with reason');

  // Latest issuer result wins: a previously VERIFIED PAN case is downgraded when the issuer now fails it.
  await db.query(`UPDATE verification_cases SET status = 'VERIFIED' WHERE auth_user_id = $1 AND verification_type = 'PAN';`, [u2.authUserId]);
  await IdentityVerificationService.verifyAndRecord({ participantId: u2.pid, pan: 'SBXPZ0004Z', aadhaarConsent: true, livePhotoCaptureRef: 'LIVE-TEST-3' }, db);
  const case3 = (await db.query(`SELECT status FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN';`, [u2.authUserId])).rows[0];
  assert(case3?.status === 'FAILED', '58.6E stale VERIFIED PAN case is downgraded by a newer FAILED issuer result (fail-closed)');

  const noAuth = await db.query(
    `INSERT INTO participants (id, participant_type, mobile_number, email, status)
     VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), 'BORROWER', $1, $2, 'PENDING_VERIFICATION') RETURNING id;`,
    [`7${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `noauth.${crypto.randomBytes(3).toString('hex')}@sandbox.test`]
  );
  const out4 = await IdentityVerificationService.verifyAndRecord(
    { participantId: Number(noAuth.rows[0].id), pan: randomIndividualPan(), aadhaarConsent: true, livePhotoCaptureRef: 'LIVE-TEST-4' },
    db
  );
  assert(out4.panVerificationCaseStatus === null && out4.decision === 'AUTO_VERIFIED', '58.6E participant without a login account: identity verified, no PAN case written');

  console.log(`\n  Phase 58.6 suite: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
