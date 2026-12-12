// Phase 65T (F65-29): the loan-application wizard saves the borrower's self-declared financial profile
// through the hardened profile API before submitting; submission requires that profile.
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { BORROWER_DECLARATION_CODES, BORROWER_DECLARATIONS_VERSION } from '../../src/lib/loan-request/declarations';
import { GET as getProfile, POST as saveProfile } from '../../src/app/api/v1/underwriting/profile/route';
import { POST as submitRoute } from '../../src/app/api/v1/loan-requests/[id]/submit/route';
import { call } from '../../scripts/uat/uat-kit';
import { trackedTestToken } from '../helpers/tracked-session';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const A = 9861; // borrower who applies
const B = 9862; // another borrower
const L = 9863; // a lender
const PROFILE = '/api/v1/underwriting/profile';
const declarations = () => Object.fromEntries(BORROWER_DECLARATION_CODES.map((c) => [c, true]));

export async function runPhase65FinancialProfileSaveTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65T (F65-29): Loan wizard saves the self-declared financial profile');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65T ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const db = await PostgresConnectionManager.getClient();
  for (const [id, role] of [[A, 'BORROWER'], [B, 'BORROWER'], [L, 'LENDER']] as const) {
    await db.query(`INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
                    VALUES (${id}, 'user${id}@finprofile.bankscart.test', 'hash', 'salt', '${role}', true) ON CONFLICT (id) DO NOTHING;`);
  }
  await db.query(`INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name) VALUES
      ('98610000-2222-3333-4444-555555555551', ${A}, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
      ('98610000-2222-3333-4444-555555555552', ${A}, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
    ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';`);
  await db.query(`INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
    VALUES ('98610000-4444-5555-6666-777777777777', ${A}, 20000000, 12, 'DEBT_CONSOLIDATION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION') ON CONFLICT (id) DO NOTHING;`);
  await db.query(`INSERT INTO underwriting_assessments (id, application_id, auth_user_id, policy_version_id, assessment_version,
      total_verified_monthly_income_paise, total_other_income_paise, total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
      indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps, current_disposable_income_paise, post_loan_disposable_income_paise,
      risk_classification, internal_score, score_label, rule_results, positive_factors, negative_factors, missing_information, recommendation, is_latest)
    VALUES ('98610000-5555-6666-7777-888888888888', '98610000-4444-5555-6666-777777777777', ${A}, 'UW_POL_2025_V1', 1,
      10000000, 0, 2500000, 0, 1800000, 2500, 4300, 7500000, 5700000, 'LOW_RISK', 780, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'APPROVE_RECOMMENDATION', true) ON CONFLICT (id) DO NOTHING;`);

  const tA = await trackedTestToken(String(A), 'BORROWER', 3600, { authUserId: A });
  const tB = await trackedTestToken(String(B), 'BORROWER', 3600, { authUserId: B });
  const tL = await trackedTestToken(String(L), 'LENDER', 3600, { authUserId: L });
  const row = async (uid: number) => (await db.query(`SELECT * FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [uid])).rows[0];

  // 1. Submission is refused while the borrower has no financial profile.
  const draft = await BorrowerLoanRequestService.createDraft({ authUserId: A, requestedAmountPaise: 20000000n, requestedTenureMonths: 12, loanPurpose: 'DEBT_CONSOLIDATION' }, db);
  const id = String(draft.id);
  const submitBody = { consentAccepted: true, declarations: declarations(), declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: '0' };
  const early = await call(submitRoute, `/api/v1/loan-requests/${id}/submit`, tA, submitBody, { id });
  check('65T.1 submission without a financial profile is refused', early.status >= 400 && early.json?.success !== true && !(await row(A)),
    { status: early.status, body: early.json });

  // 2. Borrower saves their own profile (whole paise; liabilities self-declared).
  const good = {
    employmentType: 'SALARIED', employerName: 'Example Employer', employmentDurationMonths: '36',
    netMonthlyIncomePaise: '8500000', monthlyHouseholdExpensesPaise: '2200050',
    liabilities: [{ lenderName: 'Existing loans (self-declared)', liabilityType: 'OTHER_EMI', monthlyEmiPaise: '450000', outstandingPrincipalPaise: '0', remainingTenureMonths: '0' }],
    p2pBorrowingDeclarationStatus: 'CERTIFIED_BY_BORROWER', // must be ignored by this route
  };
  const saved = await call(saveProfile, PROFILE, tA, good);
  const pA = await row(A);
  const liab = pA ? (await db.query(`SELECT liability_type, monthly_emi_paise FROM borrower_liabilities WHERE financial_profile_id = $1;`, [pA.id])).rows : [];
  check('65T.2 borrower saves own profile: exact paise stored, self-declared, EMI recorded',
    saved.status === 200 && saved.json?.success === true && String(pA?.net_monthly_income_paise) === '8500000'
      && String(pA?.monthly_household_expenses_paise) === '2200050' && pA?.income_verification_status === 'SELF_DECLARED'
      && liab.length === 1 && liab[0].liability_type === 'OTHER_EMI' && String(liab[0].monthly_emi_paise) === '450000',
    { status: saved.status, body: saved.json, row: pA && { net: pA.net_monthly_income_paise, exp: pA.monthly_household_expenses_paise }, liab });
  check('65T.3 the P2P declaration cannot be certified through the profile route (only at submission)',
    pA?.p2p_borrowing_declaration_status !== 'CERTIFIED_BY_BORROWER', { status: pA?.p2p_borrowing_declaration_status });

  // 3. Validation — whole, non-negative paise; permitted types; nothing changes on refusal.
  const bad = async (patch: Record<string, unknown>) => (await call(saveProfile, PROFILE, tA, { ...good, ...patch }));
  const results = {
    decimal: await bad({ netMonthlyIncomePaise: '8500000.5' }),
    negative: await bad({ monthlyHouseholdExpensesPaise: '-1' }),
    text: await bad({ netMonthlyIncomePaise: 'lots' }),
    zeroIncome: await bad({ netMonthlyIncomePaise: '0' }),
    missingIncome: await bad({ netMonthlyIncomePaise: undefined }),
    badType: await bad({ employmentType: 'ASTRONAUT' }),
    badLiability: await bad({ liabilities: [{ liabilityType: 'LOAN_SHARK', monthlyEmiPaise: '100' }] }),
  };
  const allRefused = Object.values(results).every((r) => r.status === 400 && r.json?.code === 'INVALID_FINANCIAL_PROFILE');
  const unchanged = String((await row(A))?.net_monthly_income_paise) === '8500000';
  check('65T.4 invalid amounts and types are refused (400) and the saved profile is unchanged', allRefused && unchanged,
    { statuses: Object.fromEntries(Object.entries(results).map(([k, r]) => [k, [r.status, r.json?.code]])), unchanged });

  // 4. Access control.
  const anon = await call(saveProfile, PROFILE, null, good);
  const lender = await call(saveProfile, PROFILE, tL, good);
  const peek = await call(getProfile, `${PROFILE}?userId=${A}`, tB);
  const bSave = await call(saveProfile, PROFILE, tB, { ...good, authUserId: A, netMonthlyIncomePaise: '100' });
  check('65T.5 anon 401, lender 403, another borrower cannot read or overwrite this borrower\'s profile',
    anon.status === 401 && lender.status === 403 && peek.status === 403 && bSave.status === 200
      && String((await row(A))?.net_monthly_income_paise) === '8500000' && String((await row(B))?.net_monthly_income_paise) === '100',
    { anon: anon.status, lender: lender.status, peek: peek.status, bSave: bSave.status });

  // 5. Wizard order: profile saved first, then the request is created and submitted.
  //    The request must carry the saved profile, and submission must succeed.
  await db.query(`UPDATE borrower_loan_requests SET status = 'WITHDRAWN' WHERE id = $1 AND status = 'DRAFT';`, [id]);
  const draft2 = await BorrowerLoanRequestService.createDraft({ authUserId: A, requestedAmountPaise: 20000000n, requestedTenureMonths: 12, loanPurpose: 'DEBT_CONSOLIDATION' }, db);
  const id2 = String(draft2.id);
  const ok = await call(submitRoute, `/api/v1/loan-requests/${id2}/submit`, tA, submitBody, { id: id2 });
  const lr = (await db.query(`SELECT status, financial_profile_id FROM borrower_loan_requests WHERE id = $1;`, [id2])).rows[0];
  check('65T.6 after saving the profile, the request links that profile and submission succeeds',
    ok.status === 200 && ok.json?.success === true && lr?.status === 'SUBMITTED' && lr?.financial_profile_id != null && String(lr.financial_profile_id) === String(pA?.id),
    { lr, profileId: pA?.id, status: ok.status, code: ok.json?.code });

  // 6. Static: the wizard saves through the API before submitting and has no invented figures.
  const page = fs.readFileSync(path.resolve(__dirname, '../../src/app/borrower/apply/page.tsx'), 'utf8');
  const submitFn = page.slice(page.indexOf('const handleSubmitApplication'));
  const saveIdx = submitFn.indexOf('saveFinancialProfile()');
  // Phase 69: the draft is created/updated by saveDraftRequest(); it must still run after the profile save.
  const createIdx = Math.max(submitFn.indexOf("fetch('/api/v1/loan-requests'"), submitFn.indexOf('saveDraftRequest()'));
  check('65T.7 wizard POSTs the profile API and saves before creating/submitting the request; no prefilled income',
    /fetch\('\/api\/v1\/underwriting\/profile', \{\s*method: 'POST'/.test(page) && saveIdx > 0 && createIdx > saveIdx
      && !/monthlyIncome: '75000'|monthlyExpenses: '25000'/.test(page) && /Self-declared/.test(page) && !/[Aa]pproval [Ll]ikelihood/.test(page),
    { saveIdx, createIdx });

  console.log(`\n  Phase 65T financial-profile suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
