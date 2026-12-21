// =============================================================================
// Phase 77: route authorisation matrix.
// Static part: every src/app/api/**/route.ts method is authenticated (or on the reviewed public /
// secret / signature lists), session routes check a role (in the route or a reviewed service
// rule), customer routes with an id scope to the caller, mutating methods are covered by CSRF or
// a reasoned exemption, pre-session endpoints are rate limited, no 5xx echoes raw error text, no
// route falls back from participant id to login id, and docs/security/ROUTE_AUTH_MATRIX.md is
// current. Runtime part: the highest-risk money routes refuse no session, the wrong role and
// another customer's record.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { call, createParticipantUser, createStaff, UatRecorder } from '../../scripts/uat/uat-kit';
import {
  analyse,
  renderMarkdown,
  middlewareCsrfExemptions,
  PUBLIC_ENDPOINTS,
  CSRF_EXEMPTIONS,
  SERVICE_ENFORCED,
  RATE_LIMITED,
  ROOT,
} from './route-auth-matrix';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { POST as closureDecision } from '../../src/app/api/v1/operations/loan-closures/[agreementId]/decision/route';
import { POST as proposeClosure } from '../../src/app/api/v1/operations/loan-closures/route';
import { POST as writeOffs } from '../../src/app/api/v1/operations/write-offs/route';
import { POST as coolingOffExits } from '../../src/app/api/v1/operations/cooling-off-exits/route';
import { POST as listingExtensions } from '../../src/app/api/v1/operations/listing-extensions/route';
import { POST as fundingCalls } from '../../src/app/api/v1/operations/funding-calls/route';
import { POST as acceptAgreement } from '../../src/app/api/v1/agreements/[id]/accept/route';
import { GET as getCommitment } from '../../src/app/api/v1/lender/commitments/[id]/route';
import { POST as withdrawCommitment } from '../../src/app/api/v1/lender/commitments/[id]/withdraw/route';
import { GET as getBorrowerLoan } from '../../src/app/api/v1/borrower/loans/[id]/route';
import { POST as postCoolingOff } from '../../src/app/api/v1/borrower/loans/[id]/cooling-off/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const REFUSED = new Set([401, 403, 404]);

export async function runPhase77RouteAuthTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 77: route authorisation matrix (every API route) + money-route refusals');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`77 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 600)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Static matrix --------------------------------------------------------------------------
  const { rows, raw5xx, fallbackParticipant } = analyse();
  const routes = new Set(rows.map((r) => r.route));
  const keys = new Set(rows.map((r) => `${r.method} ${r.route}`));
  check('77.1 every API route file was analysed (200+ routes, a method found in each)', routes.size >= 200 && rows.length >= routes.size, { routes: routes.size, methods: rows.length });
  const missingAuth = rows.filter((r) => r.auth === 'MISSING').map((r) => `${r.method} ${r.route}`);
  check('77.2 every method authenticates, or is a reviewed public / secret / signed / refusal endpoint', missingAuth.length === 0, missingAuth);
  const noRole = rows.filter((r) => r.roleCheck === 'NONE').map((r) => `${r.method} ${r.route}`);
  check('77.3 every session route checks a role in the route or under a reviewed service rule', noRole.length === 0, noRole);
  const staffWeak = rows.filter((r) => r.area === 'STAFF' && r.auth === 'SESSION' && r.roleCheck !== 'ROUTE' && !SERVICE_ENFORCED[`${r.method} ${r.route}`]).map((r) => `${r.method} ${r.route}`);
  check('77.4 staff areas (admin/operations/compliance/finance/internal/servicing) check the role in the route', staffWeak.length === 0, staffWeak);
  const noOwner = rows.filter((r) => r.ownership === 'MISSING').map((r) => `${r.method} ${r.route}`);
  check('77.5 customer routes with an id in the path scope the record to the caller (or are staff-only)', noOwner.length === 0, noOwner);
  const exemptions = middlewareCsrfExemptions();
  const unreasoned = exemptions.filter((p) => !CSRF_EXEMPTIONS[p]);
  check('77.6 every middleware CSRF exemption has a recorded reason', unreasoned.length === 0, unreasoned);
  const exemptSession = rows.filter((r) => r.csrf === 'EXEMPT' && r.auth === 'SESSION' && !/resend-verification/.test(r.route)).map((r) => `${r.method} ${r.route}`);
  check('77.7 no cookie-session mutating route is CSRF-exempt (apart from rate-limited resend)', exemptSession.length === 0, exemptSession);
  check('77.8 the lender commitment preview is no longer CSRF-exempt', !exemptions.includes('/api/v1/lender/commitments/preview'), exemptions);
  const rlMissing = Object.keys(RATE_LIMITED).filter((k) => !rows.some((r) => `${r.method} ${r.route}` === k && r.rateLimit === 'YES'));
  check('77.9 sign-in, sign-up, recovery, email verification, KYC retries and the unsigned webhook are rate limited', rlMissing.length === 0, rlMissing);
  check('77.10 no 5xx response echoes raw error.message / stack', raw5xx.length === 0, raw5xx);
  check('77.11 no route falls back from participant id to the login id', fallbackParticipant.length === 0, fallbackParticipant);
  const stalePublic = Object.keys(PUBLIC_ENDPOINTS).filter((k) => !keys.has(k));
  const staleService = Object.keys(SERVICE_ENFORCED).filter((k) => !keys.has(k));
  check('77.12 the reviewed allowlists name only routes that exist (no stale entries)', stalePublic.length === 0 && staleService.length === 0, { stalePublic, staleService });
  const publicMutating = rows.filter((r) => r.auth === 'PUBLIC' && r.method !== 'GET' && !RATE_LIMITED[`${r.method} ${r.route}`]).map((r) => `${r.method} ${r.route}`);
  check('77.13 every public mutating endpoint is rate limited', publicMutating.length === 0, publicMutating);
  const doc = path.join(ROOT, 'docs', 'security', 'ROUTE_AUTH_MATRIX.md');
  const current = fs.existsSync(doc) ? fs.readFileSync(doc, 'utf8') : '';
  check('77.14 docs/security/ROUTE_AUTH_MATRIX.md matches the source (regenerate with scripts/security/route-auth-matrix.ts)', current === renderMarkdown(rows), { exists: !!current });

  const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  check('77.15 RBAC and admin error responses redact internal text',
    /error: redactInternal\(msg\)/.test(read('src/lib/auth/rbac.ts')) && /ADMIN_OPERATION_ERROR', error: internalErrorMessage\(err\)/.test(read('src/lib/admin/admin-rbac.ts')));
  check('77.16 servicing loan account: lenders and other roles refused, borrower must own it',
    /requireBorrowerOwnership[\s\S]*else if \(!auth\.isOperations && !auth\.isCompliance && !auth\.isCollections\)/.test(read('src/app/api/v1/servicing/loans/[id]/route.ts'))
      && /requireBorrowerOwnership[\s\S]*else if \(!auth\.isOperations\)/.test(read('src/app/api/v1/servicing/loans/[id]/repayments/route.ts')));

  // ---- Runtime refusals on money routes -------------------------------------------------------
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(`p77${crypto.randomBytes(3).toString('hex')}`);
  try {
    const borrower = await createParticipantUser(db, rec, 'BORROWER', 'p77-borrower');
    const lender = await createParticipantUser(db, rec, 'LENDER', 'p77-lender');
    const otherLender = await createParticipantUser(db, rec, 'LENDER', 'p77-lender-2');
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const note = { notes: 'Phase 77 authorisation probe only.' };

    const cases: Array<[string, any, string, string | null, unknown, Record<string, string> | undefined]> = [
      ['pay-in pay: no session', payPayin, '/api/v1/lender/payins/1/pay', null, {}, { id: '1' }],
      ['pay-in pay: borrower', payPayin, '/api/v1/lender/payins/1/pay', borrower.token, {}, { id: '1' }],
      ['funding call: no session', fundingCalls, '/api/v1/operations/funding-calls', null, { agreementId: '1' }, undefined],
      ['funding call: lender', fundingCalls, '/api/v1/operations/funding-calls', lender.token, { agreementId: '1' }, undefined],
      ['disbursement request: borrower', requestDisbursement, '/api/v1/operations/disbursements', borrower.token, { agreementId: '1' }, undefined],
      ['disbursement approve: no session', approveDisbursement, '/api/v1/operations/disbursements/1/approve', null, note, { id: '1' }],
      ['disbursement approve: lender', approveDisbursement, '/api/v1/operations/disbursements/1/approve', lender.token, note, { id: '1' }],
      ['disbursement execute: borrower', executeDisbursement, '/api/v1/operations/disbursements/1/execute', borrower.token, note, { id: '1' }],
      ['disbursement execute: maker (not finance)', executeDisbursement, '/api/v1/operations/disbursements/1/execute', maker.token, note, { id: '1' }],
      ['collection distribute: lender', distribute, '/api/v1/operations/collections/1/distribute', lender.token, {}, { id: '1' }],
      ['collection distribute: no session', distribute, '/api/v1/operations/collections/1/distribute', null, {}, { id: '1' }],
      ['closure propose: borrower', proposeClosure, '/api/v1/operations/loan-closures', borrower.token, { agreementId: '1', ...note }, undefined],
      ['closure decision: lender', closureDecision, '/api/v1/operations/loan-closures/1/decision', lender.token, { decision: 'APPROVE', ...note }, { agreementId: '1' }],
      ['write-off: borrower', writeOffs, '/api/v1/operations/write-offs', borrower.token, { stage: 'PROPOSE', agreementId: '1', ...note }, undefined],
      ['write-off: lender', writeOffs, '/api/v1/operations/write-offs', lender.token, { stage: 'DECIDE', writeOffId: '1', decision: 'APPROVE', ...note }, undefined],
      ['cooling-off exit: lender with an unknown stage', coolingOffExits, '/api/v1/operations/cooling-off-exits', lender.token, { stage: 'NOPE', id: '1', ...note }, undefined],
      ['cooling-off exit review: lender', coolingOffExits, '/api/v1/operations/cooling-off-exits', lender.token, { stage: 'MAKER', id: '1', decision: 'RECOMMEND', ...note }, undefined],
      ['listing extension: borrower', listingExtensions, '/api/v1/operations/listing-extensions', borrower.token, { stage: 'PROPOSE', listingId: '1', extraDays: 7, ...note }, undefined],
      ['agreement accept: no session', acceptAgreement, '/api/v1/agreements/1/accept', null, {}, { id: '1' }],
      ['agreement accept: another customer on a missing agreement', acceptAgreement, '/api/v1/agreements/999999999/accept', otherLender.token, { expectedContentHash: 'a'.repeat(64), commitmentId: '1' }, { id: '999999999' }],
      ['commitment detail: borrower', getCommitment, '/api/v1/lender/commitments/1', borrower.token, undefined, { id: '1' }],
      ['commitment withdraw: maker (staff cannot act for a lender)', withdrawCommitment, '/api/v1/lender/commitments/1/withdraw', maker.token, {}, { id: '1' }],
      ['borrower loan: lender', getBorrowerLoan, '/api/v1/borrower/loans/1', lender.token, undefined, { id: '1' }],
      ['borrower cooling-off exit: lender', postCoolingOff, '/api/v1/borrower/loans/1/cooling-off', lender.token, {}, { id: '1' }],
      ['borrower repayment: lender', payRepayment, '/api/v1/borrower/repayments/pay', lender.token, { agreementId: '1' }, undefined],
      ['borrower repayment: no session', payRepayment, '/api/v1/borrower/repayments/pay', null, { agreementId: '1' }, undefined],
    ];
    const results: Array<{ name: string; status: number }> = [];
    for (const [name, handler, url, token, body, params] of cases) {
      let status = -1;
      try {
        status = (await call(handler, url, token, body, params)).status;
      } catch (e: any) {
        status = -2;
        results.push({ name: `${name} (threw ${String(e?.message || e).slice(0, 80)})`, status });
        continue;
      }
      results.push({ name, status });
    }
    const allowed = results.filter((r) => !REFUSED.has(r.status));
    check(`77.17 ${cases.length} money/ownership probes are all refused (401/403/404), none reach the action`, allowed.length === 0, allowed);
    const noSession = results.filter((r) => r.name.endsWith('no session'));
    check('77.18 every no-session probe gets 401 or 403', noSession.every((r) => r.status === 401 || r.status === 403), noSession);
    const wrongRole = results.filter((r) => /: (borrower|lender|maker)/.test(r.name) && !/missing agreement/.test(r.name));
    check('77.19 wrong-role probes are refused before any lookup (403, or 404 only where the record is checked first)', wrongRole.every((r) => r.status === 403 || r.status === 404), wrongRole);
  } catch (e: any) {
    check('77.R runtime probes ran', false, String(e?.message || e));
  }

  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  runPhase77RouteAuthTests().then((r) => {
    console.log(`\nPassed: ${r.passed}, Failed: ${r.failed}`);
    process.exit(r.failed ? 1 : 0);
  });
}
