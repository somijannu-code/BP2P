// Phase 65 (F65-24): borrower loan-request declarations — shown on the active application screen,
// required by the server (fail closed), canonical text/version stored, Para 27/30 re-certified at submit.
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { BORROWER_DECLARATIONS, BORROWER_DECLARATION_CODES, BORROWER_DECLARATIONS_VERSION } from '../../src/lib/loan-request/declarations';
import { POST as submitRoute } from '../../src/app/api/v1/loan-requests/[id]/submit/route';
import { call } from '../../scripts/uat/uat-kit';
import { trackedTestToken } from '../helpers/tracked-session';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const UID = 9851;
const all = () => Object.fromEntries(BORROWER_DECLARATION_CODES.map((c) => [c, true]));

export async function runPhase65BorrowerDeclarationTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65 (F65-24): Borrower loan-request declarations');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`DECL ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const db = await PostgresConnectionManager.getClient();
  await db.query(`INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
                  VALUES (${UID}, 'borrower${UID}@decl.bankscart.test', 'hash', 'salt', 'BORROWER', true) ON CONFLICT (id) DO NOTHING;`);
  await db.query(`INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name) VALUES
      ('98510000-2222-3333-4444-555555555551', ${UID}, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
      ('98510000-2222-3333-4444-555555555552', ${UID}, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
    ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';`);
  // Profile deliberately NOT yet certified: the declaration at submission must certify it.
  await db.query(`INSERT INTO borrower_financial_profiles (id, auth_user_id, employment_type, employer_name, employment_duration_months,
      occupation_category, gross_monthly_income_paise, net_monthly_income_paise, monthly_household_expenses_paise,
      declared_other_p2p_outstanding_paise, p2p_borrowing_declaration_status)
    VALUES ('98510000-3333-4444-5555-666666666666', ${UID}, 'SALARIED', 'Example Employer', 36, 'IT_SOFTWARE', 12000000, 10000000, 2500000, 0, 'PENDING_DECLARATION')
    ON CONFLICT (id) DO NOTHING;`);
  await db.query(`INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
    VALUES ('98510000-4444-5555-6666-777777777777', ${UID}, 20000000, 12, 'DEBT_CONSOLIDATION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION') ON CONFLICT (id) DO NOTHING;`);
  await db.query(`INSERT INTO underwriting_assessments (id, application_id, auth_user_id, policy_version_id, assessment_version,
      total_verified_monthly_income_paise, total_other_income_paise, total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
      indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps, current_disposable_income_paise, post_loan_disposable_income_paise,
      risk_classification, internal_score, score_label, rule_results, positive_factors, negative_factors, missing_information, recommendation, is_latest)
    VALUES ('98510000-5555-6666-7777-888888888888', '98510000-4444-5555-6666-777777777777', ${UID}, 'UW_POL_2025_V1', 1,
      10000000, 0, 2500000, 0, 1800000, 2500, 4300, 7500000, 5700000, 'LOW_RISK', 780, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
      '[]'::jsonb, '["Good income"]'::jsonb, '[]'::jsonb, '[]'::jsonb, 'APPROVE_RECOMMENDATION', true) ON CONFLICT (id) DO NOTHING;`);

  const token = await trackedTestToken(String(UID), 'BORROWER', 3600, { authUserId: UID });
  const draft = await BorrowerLoanRequestService.createDraft({ authUserId: UID, requestedAmountPaise: 20000000n, requestedTenureMonths: 12, loanPurpose: 'DEBT_CONSOLIDATION' }, db);
  const id = String(draft.id);
  const P = `/api/v1/loan-requests/${id}/submit`;
  const submit = (body: unknown) => call(submitRoute, P, token, body, { id });

  // 1. Route refuses each missing declaration with the exact code and list.
  const none = await submit({ consentAccepted: true });
  check('D.1 no declarations → 400 DECLARATION_REQUIRED listing every code and the P2P amount',
    none.status === 400 && none.json?.code === 'DECLARATION_REQUIRED'
      && JSON.stringify(none.json?.missing) === JSON.stringify([...BORROWER_DECLARATION_CODES, 'P2P_OTHER_PLATFORMS_AMOUNT']),
    { status: none.status, body: none.json });
  let eachOk = true; const eachDetail: unknown[] = [];
  for (const code of BORROWER_DECLARATION_CODES) {
    const d = all(); d[code] = false;
    const r = await submit({ consentAccepted: true, declarations: d, declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: '0' });
    const ok = r.status === 400 && r.json?.code === 'DECLARATION_REQUIRED' && JSON.stringify(r.json?.missing) === JSON.stringify([code]);
    if (!ok) { eachOk = false; eachDetail.push({ code, status: r.status, body: r.json }); }
  }
  check('D.2 each single unticked declaration is refused by name', eachOk, eachDetail);
  const truthy = await submit({ consentAccepted: true, declarations: { ...all(), INFORMATION_TRUE: 'yes' }, declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: '0' });
  const noAmount = await submit({ consentAccepted: true, declarations: all(), declarationsVersion: BORROWER_DECLARATIONS_VERSION });
  check('D.3 only strict true counts; a missing P2P amount is refused',
    truthy.status === 400 && JSON.stringify(truthy.json?.missing) === '["INFORMATION_TRUE"]'
      && noAmount.status === 400 && JSON.stringify(noAmount.json?.missing) === '["P2P_OTHER_PLATFORMS_AMOUNT"]',
    { truthy: truthy.json, noAmount: noAmount.json });
  const stale = await submit({ consentAccepted: true, declarations: all(), declarationsVersion: 'OLD-V0', declaredOtherP2pOutstandingPaise: '0' });
  const badAmt = await submit({ consentAccepted: true, declarations: all(), declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: '12.5' });
  check('D.4 stale declarations version → 409; non-integer amount → 400 INVALID_DECLARED_AMOUNT',
    stale.status === 409 && stale.json?.code === 'DECLARATIONS_VERSION_MISMATCH' && badAmt.status === 400 && badAmt.json?.code === 'INVALID_DECLARED_AMOUNT',
    { stale: [stale.status, stale.json?.code], badAmt: [badAmt.status, badAmt.json?.code] });

  // 2. Service fails closed for any caller.
  const svcErr = async (p: any) => BorrowerLoanRequestService.submitRequest(p, db).then(() => 'OK', (e: any) => String(e.message));
  const e1 = await svcErr({ loanRequestId: id, authUserId: UID, consentAccepted: true });
  const e2 = await svcErr({ loanRequestId: id, authUserId: UID, consentAccepted: true, declarations: all(), declarationsVersion: BORROWER_DECLARATIONS_VERSION });
  check('D.5 service: consent alone is not enough; without a P2P amount an uncertified profile is refused',
    e1.startsWith('DECLARATION_REQUIRED:') && e2.startsWith('DECLARATION_REQUIRED: P2P_AGGREGATE_LIMIT'), { e1, e2 });

  // 3. Para 27 cap uses the declared amount; a refused submission changes nothing.
  const cap = await submit({ consentAccepted: true, declarations: all(), declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: String(900000n * 100n) });
  const profAfterCap = (await db.query(`SELECT p2p_borrowing_declaration_status, declared_other_p2p_outstanding_paise FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [UID])).rows[0];
  check('D.6 declaring ₹9,00,000 elsewhere + this ₹2,00,000 request → refused (₹10L cap); profile unchanged (rolled back)',
    cap.status === 400 && /CAP_EXCEEDED|ELIGIBILITY_GATE_FAILED/.test(cap.json?.code || '') && profAfterCap?.p2p_borrowing_declaration_status === 'PENDING_DECLARATION'
      && String(profAfterCap?.declared_other_p2p_outstanding_paise) === '0',
    { status: cap.status, code: cap.json?.code, error: cap.json?.error, prof: profAfterCap });

  // 4. Accepted: canonical text and version stored, client text ignored, profile certified.
  const ok = await submit({ consentAccepted: true, declarations: all(), declarationsVersion: BORROWER_DECLARATIONS_VERSION, declaredOtherP2pOutstandingPaise: '0',
    consentText: 'CLIENT-SUPPLIED TEXT MUST NOT BE STORED', consentVersion: 'CLIENT-V9' });
  const row = (await db.query(`SELECT status, borrower_consent_accepted, borrower_consent_version, borrower_consent_text FROM borrower_loan_requests WHERE id = $1;`, [id])).rows[0];
  let stored: any = null; try { stored = JSON.parse(row?.borrower_consent_text || ''); } catch { stored = null; }
  const prof = (await db.query(`SELECT p2p_borrowing_declaration_status, declared_other_p2p_outstanding_paise, p2p_borrowing_declaration_text FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [UID])).rows[0];
  check('D.7 all declarations + amount → submitted', ok.status === 200 && ok.json?.success === true && row?.status === 'SUBMITTED' && row?.borrower_consent_accepted === true,
    { status: ok.status, body: ok.json, row: row?.status });
  check('D.8 stored consent = server canonical version and every declaration text (client text ignored)',
    row?.borrower_consent_version === BORROWER_DECLARATIONS_VERSION && !/CLIENT-SUPPLIED/.test(row?.borrower_consent_text || '')
      && stored?.version === BORROWER_DECLARATIONS_VERSION && stored?.declaredOtherP2pOutstandingPaise === '0'
      && BORROWER_DECLARATIONS.every((d) => stored?.accepted?.some((a: any) => a.code === d.code && a.text === d.text && a.reference === d.reference)),
    { version: row?.borrower_consent_version, stored });
  check('D.9 Para 27/30 declaration certified on the profile at submission',
    prof?.p2p_borrowing_declaration_status === 'CERTIFIED_BY_BORROWER' && String(prof?.declared_other_p2p_outstanding_paise) === '0'
      && String(prof?.p2p_borrowing_declaration_text || '').startsWith(BORROWER_DECLARATIONS_VERSION), prof);

  // 5. The active application screen shows them and blocks submit until all are ticked.
  const page = fs.readFileSync(path.resolve(__dirname, '../../src/app/borrower/apply/page.tsx'), 'utf8');
  const mod = fs.readFileSync(path.resolve(__dirname, '../../src/lib/loan-request/declarations.ts'), 'utf8');
  check('D.10 page renders the canonical declarations (title, text, reference) from the shared module',
    /from '@\/lib\/loan-request\/declarations'/.test(page) && /BORROWER_DECLARATIONS\.map\(/.test(page) && /\{d\.title\}/.test(page) && /\{d\.text\}/.test(page) && /\{d\.reference\}/.test(page)
      && BORROWER_DECLARATIONS.every((d) => mod.includes(d.title)) && /paragraphs 27 and 30/.test(mod));
  check('D.11 unticked by default, amount must be typed, submit disabled until all are accepted; sends declarations with CSRF',
    /useState<Record<string, boolean>>\(\{\}\)/.test(page) && /useState\(''\)/.test(page) && /disabled=\{submitting \|\| !allDeclared\}/.test(page)
      && /declarations: accepted/.test(page) && /declarationsVersion: BORROWER_DECLARATIONS_VERSION/.test(page) && /csrfHeaders\(\)/.test(page)
      && !/agreeModelA|partner NBFCs/.test(page) && /indicative only/.test(page));

  console.log(`\n  Borrower declarations suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
