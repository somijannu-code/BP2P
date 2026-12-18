// Phase 71: fixes found by running one sandbox loan end to end (apply → listing → commitment →
// formation → agreement → disbursement → EMI → lender payout).
import * as fs from 'fs';
import * as path from 'path';
import { indiaDate } from '../../src/lib/time/india-date';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase71JourneyFixTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 71: end-to-end journey fixes');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`71J ${name}`); console.log(`  ✗ ${name}`); }
  };

  // A DATE read by node-postgres on an IST server is local midnight IST = previous day 18:30 UTC.
  check('71J.1 IST-midnight Date keeps its calendar day', indiaDate(new Date('2026-12-17T18:30:00.000Z')) === '2026-12-18');
  check('71J.2 UTC-midnight Date keeps its calendar day', indiaDate(new Date('2026-12-18T00:00:00.000Z')) === '2026-12-18');
  check('71J.3 strings and nulls pass through', indiaDate('2027-01-18') === '2027-01-18' && indiaDate(null) === null);

  const disb = read('src/lib/disbursement/disbursement-service.ts');
  check('71J.4 repayment schedule anchor uses the India calendar date (no toISOString shift)', /indiaDate\(vd\)/.test(disb) && !/vd\.toISOString\(\)/.test(disb));

  const rs = read('src/lib/loan-formation/readiness-service.ts');
  check('71J.5 maker/checker conflict checks never compare a login id with a participant id',
    !/makerUserId\.toString\(\) === borrowerParticipantId/.test(rs) && !/checkerUserId\.toString\(\) === checkerBorrowerParticipantId/.test(rs)
    && !/c\.lenderId === (maker|checker)UserId\.toString\(\)/.test(rs));
  check('71J.6 self-approval still refused by login id and by participant id',
    /makerUserId\.toString\(\) === borrowerAuthUserId/.test(rs) && /checkerParticipantId && checkerParticipantId === checkerBorrowerParticipantId/.test(rs));

  const views = read('src/lib/collections/views.ts');
  check('71J.7 borrower loans come from disbursed P2P agreements', /export async function listBorrowerLoans/.test(views) && /a\.status = 'DISBURSED'/.test(views));
  const loansPage = read('src/app/borrower/loans/page.tsx');
  const detailPage = read('src/app/borrower/loans/[loanId]/page.tsx');
  check('71J.8 My loans and loan detail read the borrower loans API', /\/api\/v1\/borrower\/loans'/.test(loansPage) && /\/api\/v1\/borrower\/loans\/\$\{loanId\}/.test(detailPage));
  const route = read('src/app/api/v1/borrower/loans/[id]/route.ts');
  check('71J.9 loan detail is limited to the signed-in borrower', /requireExactRole\(auth, \['BORROWER'\]\)/.test(route) && /requireBorrowerParticipantId/.test(route));

  return { passed, failed: errors.length, errors };
}
