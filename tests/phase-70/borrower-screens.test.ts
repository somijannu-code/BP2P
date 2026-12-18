// Phase 70: borrower screens read the fields their APIs actually return (source guards).
import * as fs from 'fs';
import * as path from 'path';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase70BorrowerScreensTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 70: borrower screens match their APIs');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`70 ${name}`); console.log(`  ✗ ${name}`); }
  };

  const loans = read('src/app/borrower/loans/page.tsx');
  const loansApi = read('src/app/api/v1/servicing/loans/route.ts');
  // Phase 71: loans from the current journey live in p2p_loan_agreements; the pages read
  // /api/v1/borrower/loans (the legacy /servicing/loans table is never written by this journey).
  check('70.1 My loans reads the borrower loans API and real column names',
    /setLoans\(Array\.isArray\(data\.loans\)/.test(loans) && /\/api\/v1\/borrower\/loans'/.test(loans)
      && /current_principal_outstanding_paise/.test(loans) && !/account_status/.test(loans) && !/data\.servicingAccounts/.test(loans));

  const detail = read('src/app/borrower/loans/[loanId]/page.tsx');
  check('70.2 Loan detail maps the borrower loan into servicingAccount and reads schedule rows',
    /currentPrincipalOutstandingPaise: l\.current_principal_outstanding_paise/.test(detail) && /data\.schedule/.test(detail)
      && /principal_due_paise/.test(detail) && !/repaymentSchedules/.test(detail));

  const offers = read('src/app/borrower/offers/page.tsx');
  const offersApi = read('src/app/api/v1/borrower/offers/route.ts');
  check('70.3 Lender commitments reads data.offers with the route field names',
    /data\.offers/.test(offers) && !/data\.loanRequests/.test(offers) && /offer\.loanRequestId/.test(offers)
      && /offer\.fundingProgressPercent/.test(offers) && /offer\.committedAmountPaise/.test(offers) && /offer\.purpose/.test(offers));
  check('70.4 Offers API falls back to the live listing for progress before a formation evaluation exists',
    /LEFT JOIN marketplace_listings ml ON ml\.loan_request_id = r\.id/.test(offersApi) && /listingStatus/.test(offersApi));
  check('70.5 Sign-agreement button only when an agreement exists', /offer\.agreement \? \(/.test(offers));

  const app = read('src/app/borrower/applications/[applicationId]/page.tsx');
  check('70.6 Draft "submit" goes to the application form (declarations) instead of a body-less POST',
    !/handleSubmitDraft/.test(app) && /href="\/borrower\/apply"/.test(app));
  check('70.7 Borrower can answer an information request and resubmit a returned application',
    /respond-info/.test(app) && /responseNotes/.test(app) && /resubmit/.test(app) && /correctionExplanation/.test(app)
      && /csrfHeaders\(\)/.test(app));
  check('70.8 Application pages use loanPurpose (the DTO field)',
    /application\.loanPurpose/.test(app) && /app\.loanPurpose/.test(read('src/app/borrower/applications/page.tsx')));

  const profile = read('src/app/borrower/profile/page.tsx');
  check('70.9 Profile shows real masked PAN/Aadhaar, no placeholder values',
    /profile\?\.panMasked/.test(profile) && /aadhaarLast4/.test(profile) && !/XXXXX0000X|XXXX-XXXX-0000/.test(profile));
  check('70.10 Profile saves only the fields the API saves (no fake "banking coordinates updated")',
    /monthlyIncomePaise:/.test(profile) && /employmentType: formData\.employmentType/.test(profile)
      && !/bankAccount: \{/.test(profile) && !/banking coordinates/.test(profile));

  const repay = read('src/app/borrower/repayments/page.tsx');
  check('70.11 Pay EMI page adapts data.data (not data.dashboard)', /const d = data\.data/.test(repay) && !/setDashboard\(data\.dashboard\)/.test(repay));

  const agr = read('src/app/borrower/agreements/page.tsx');
  check('70.12 Agreements list normalises snake_case rows and uses migration-044 statuses',
    /a\.agreement_number/.test(agr) && /AGREEMENT_PENDING_ACCEPTANCE/.test(agr) && !/PENDING_BORROWER_SIGNATURE/.test(agr));

  return { passed, failed: errors.length, errors };
}
