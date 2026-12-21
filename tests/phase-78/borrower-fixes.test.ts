// Phase 78: borrower-side fixes from the 21 Dec live sweep — next-EMI card, EMI dates one day early,
// application timeline, active-loan count, Hindi on settings and repayments, KYC page and apply gate.
import fs from 'fs';
import path from 'path';
import { indiaDate } from '../../src/lib/time/india-date';
import { RepaymentScheduleService } from '../../src/lib/servicing/schedule-service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

export async function runPhase78BorrowerTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 78: borrower fixes (next EMI, EMI dates, timeline, KYC, Hindi)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`78B ${name}: ${JSON.stringify(detail ?? '').slice(0, 240)}`); console.log(`  ✗ ${name}`); }
  };
  try {
    // ---- 1. EMI dates: a DATE read by node-postgres is a Date at the server's local midnight ------
    const istMidnight = new Date('2027-02-17T00:00:00+05:30'); // server running in India
    const utcMidnight = new Date('2027-02-17T00:00:00Z');      // server running in UTC
    check('78B.1 the old toISOString() reading shifts an India-midnight DATE to the previous day (the bug)', istMidnight.toISOString().slice(0, 10) === '2027-02-16');
    check('78B.2 indiaDate() returns the stored calendar day whether the server runs in IST or UTC',
      indiaDate(istMidnight) === '2027-02-17' && indiaDate(utcMidnight) === '2027-02-17' && indiaDate('2027-02-17') === '2027-02-17');
    const row = {
      id: 1, schedule_id: 1, agreement_id: 1, installment_number: 2, due_date: istMidnight,
      opening_principal_paise: '0', scheduled_principal_paise: '0', scheduled_interest_paise: '0', total_installment_paise: '358208',
      outstanding_principal_paise: '0', outstanding_interest_paise: '0', outstanding_total_paise: '358208', paid_principal_paise: '0', paid_interest_paise: '0',
      paid_total_paise: '0', closing_principal_paise: '0', dpd: 0, dpd_bucket: 'NOT_DUE', installment_uuid: 'x', status: 'SCHEDULED', last_payment_date: istMidnight, ledger_version: 1, created_at: new Date(), updated_at: new Date(),
    };
    const mapped: any = RepaymentScheduleService.mapInstallmentRow(row as any);
    check('78B.3 schedule rows keep the stored due date (17 Feb, not 16 Feb) on an India-time server', mapped.due_date === '2027-02-17' && mapped.last_payment_date === '2027-02-17', mapped.due_date);

    const services = ['src/lib/servicing/schedule-service.ts', 'src/lib/servicing/delinquency.ts', 'src/lib/servicing/delinquency-service.ts', 'src/lib/servicing/collections.ts', 'src/lib/collections/payoff.ts'];
    const offenders = services.filter((f) => /(due_date|follow_up_date|value_date|vd|last_payment_date|oldest_unpaid_due_date)[^\n]{0,80}\.toISOString\(\)/.test(read(f)));
    check('78B.4 DATE columns in schedule, delinquency, collections and payoff services are no longer read with toISOString()', offenders.length === 0, offenders);
    check('78B.5 borrower instalment and collection lists return DATE columns as text',
      /to_char\(i\.due_date, 'YYYY-MM-DD'\) AS due_date/.test(read('src/lib/collections/views.ts'))
      && /to_char\(received_on, 'YYYY-MM-DD'\) AS received_on/.test(read('src/lib/collections/collection-service.ts')));
    check('78B.6 event-set hash input is unchanged (stored hashes stay reproducible)', !read('src/lib/servicing/types.ts').includes('indiaDate'));

    // ---- 2. Borrower home: next EMI card and active-loan count ------------------------------------
    const dash = read('src/app/api/v1/borrower/dashboard/route.ts');
    check('78B.7 next EMI is built from the earliest owed instalment with installmentNumber, dueDate and amountPaise',
      /nextInstallment = \{[\s\S]{0,200}installmentNumber: inst\.installment_number,[\s\S]{0,60}dueDate: inst\.due_date,[\s\S]{0,60}amountPaise: inst\.outstanding_total_paise/.test(dash));
    check('78B.8 closed, settled, cancelled and written-off loans are not counted as active',
      /const ENDED = \['COMPLETED', 'SETTLED', 'CANCELLED', 'WRITTEN_OFF'\]/.test(dash) && /activeLoansCount: activeSchedules\.length/.test(dash));
    check('78B.9 the next-step text no longer reads undefined fields (due_date / total_installment_paise)',
      !/nextInstallment\.due_date|nextInstallment\.total_installment_paise|nextInstallment\.installment_number/.test(dash));
    const home = read('src/app/borrower/page.tsx');
    check('78B.10 the home Next EMI card reads amountPaise, installmentNumber and dueDate',
      /servicing\.nextInstallment\.amountPaise/.test(home) && /servicing\.nextInstallment\.installmentNumber/.test(home) && /formatIndiaDate\(servicing\.nextInstallment\.dueDate\)/.test(home)
      && !/nextInstallment\.total_installment_paise/.test(home));

    // ---- 3. Application timeline -------------------------------------------------------------------
    const lr = read('src/app/api/v1/loan-requests/[id]/route.ts');
    check('78B.11 the journey carries the review date and, while funding is open, the funding deadline',
      /reviewedAt: iso\(lr\.checkerDecidedAt \?\? lr\.checker_decided_at\)/.test(lr) && /fundingClosesAt:/.test(lr) && /expires_at FROM marketplace_listings/.test(lr));
    const detail = read('src/app/borrower/applications/[applicationId]/page.tsx');
    check('78B.12 a listed application marks "Shown to lenders" done and dates the review step',
      /journey\?\.listedAt \|\| \(listing && \['ACTIVE', 'FUNDING_IN_PROGRESS', 'PAUSED'\]\.includes\(listing\.status\)\) \? 4 : 2/.test(detail)
      && /UNDERWRITING_REVIEW: journey\?\.reviewedAt/.test(detail) && /closes \{date\}/.test(detail));

    // ---- 4. KYC page, apply gate, loans list, status badge -----------------------------------------
    const kyc = read('src/app/borrower/kyc/page.tsx');
    check('78B.13 a verified borrower is not offered a fresh verification', /\{!loading && !verified && <IdentityWorkflowPanel \/>\}/.test(kyc) && kyc.includes("tp('Validated (Sandbox)')"));
    const apply = read('src/app/borrower/apply/page.tsx');
    check('78B.14 the application form stays closed until identity is verified', /identity\.kycStatus !== 'VERIFIED'[\s\S]{0,600}Finish verification first/.test(apply));
    check('78B.15 the server still refuses a submission without verified KYC', /if \(!kycVerified\) blockingReasons\.push/.test(read('src/lib/loan-request/service.ts')));
    const comps = read('src/components/borrower/BorrowerComponents.tsx');
    check('78B.16 a borrower who has not started verification is not shown "Verification in progress"',
      /const isPending = status === 'IN_REVIEW' \|\| status === 'IN_PROGRESS';/.test(comps));
    check('78B.17 a closed loan shows only "Closed", without a repayment status badge',
      /loan\.dpd_bucket && !\['CLOSED', 'SETTLED', 'CANCELLED'\]\.includes\(String\(loan\.status\)\)/.test(read('src/app/borrower/loans/page.tsx')));

    // ---- 5. Hindi and plain words on settings and repayments ---------------------------------------
    const prefs = read('src/components/notifications/NotificationPreferencesPanel.tsx');
    check('78B.18 notification preference rows and channels go through translation', /\{tp\(c\.label\)\}/.test(prefs) && /tp\(CHANNEL_LABEL\[ch\] \|\| ch\)/.test(prefs));
    const dpdp = read('src/components/privacy/DpdpPrivacyPanel.tsx');
    check('78B.19 the privacy panel shows plain words, not ACTIVE_CONTRACT or DSAR jargon, and is translated',
      /ERASURE_BLOCKER_TEXT/.test(dpdp) && !/Erasure Eligibility: /.test(dpdp) && !/DSAR export generated/.test(dpdp) && /useI18n\(\)/.test(dpdp));
    check('78B.20 repayments: "Pay next EMI" and the EMIs-left line are translated',
      /tp\('Pay next EMI'\)/.test(read('src/app/borrower/repayments/page.tsx'))
      && /tpv\('\{n\} EMIs left · valid until end of today'/.test(read('src/components/borrower/BorrowerPayoffPanel.tsx')));
    const emi = read('src/components/borrower/BorrowerEmiPaymentsPanel.tsx');
    check('78B.21 EMI payment history shows formatted India dates and a translated sandbox label',
      /formatIndiaDate\(String\(v\)\.slice\(0, 10\)\)/.test(emi) && /tp\('Sandbox \(simulated\)'\)/.test(emi));
  } catch (e: any) {
    errors.push(`78B UNEXPECTED: ${e?.message || e}`);
    console.log(`  ✗ unexpected error: ${e?.message || e}`);
  }
  return { passed, failed: errors.length, errors };
}
