// F65-28: no fabricated credit score / grade on the listing path. A listing must carry a real underwriting
// assessment; listings without one are shown as "not assessed" (nulls), never a default value.
import fs from 'fs';
import path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { MarketplaceService, assessmentView } from '../../src/lib/marketplace/service';
import { GET as discoveryGet } from '../../src/app/api/v1/marketplace/listings/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');

export async function runPhase65NoFabricatedScoreTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65 (F65-28): No fabricated credit scores on listings');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`F65-28 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Static: the fallback literals are gone from the listing path --------------------------------------
  const svc = fs.readFileSync(path.join(ROOT, 'src/lib/marketplace/service.ts'), 'utf8');
  const prof = fs.readFileSync(path.join(ROOT, 'src/app/api/v1/borrower/profile/route.ts'), 'utf8');
  const ui = ['src/app/lender/marketplace/page.tsx', 'src/app/lender/marketplace/[id]/page.tsx'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  check('S.1 listing service has no default score / grade / income fallbacks',
    !/(\|\||\?\?)\s*750\b/.test(svc) && !/:\s*750;/.test(svc) && !/risk_grade\s*\|\|\s*'GRADE_/.test(svc) && !/\|\|\s*5000000n/.test(svc)
      && !/'₹50,000 - ₹75,000'/.test(svc) && !/risk_category\s*\|\|\s*'MODERATE_RISK'/.test(svc));
  check('S.2 borrower profile API invents no bureau score, FOIR or PAN', !/bureau_score\s*\|\|\s*750/.test(prof) && !/ABCDE\*\*\*\*F/.test(prof) && !/calculated_foir_bps\s*\|\|\s*2800/.test(prof));
  check('S.3 lender listing screens invent no grade or "Verified" income', !/riskGrade\s*\|\|\s*'GRADE_B'/.test(ui) && !/IncomeBracket\s*\|\|\s*'Verified'/.test(ui));

  // ---- Unit: provenance rule -------------------------------------------------------------------------
  const legacy = assessmentView({ underwriting_assessment_id: null, internal_score: null, credit_score: 750, risk_grade: 'GRADE_B', risk_category: 'MODERATE_RISK', borrower_income_bracket: '₹50,000 - ₹75,000' }, null);
  const real = assessmentView({ underwriting_assessment_id: 'abc', internal_score: 742, risk_grade: 'GRADE_C', risk_category: 'HIGH_RISK', borrower_income_bracket: '₹1,00,000+' }, '2026-12-01T00:00:00.000Z');
  check('U.1 listing without a linked assessment shows nothing (no default)', legacy.internalScore === null && legacy.riskGrade === null && legacy.riskCategory === null && legacy.borrowerIncomeBracket === null, legacy);
  check('U.2 listing with a real assessment shows the exact values and date',
    real.internalScore === 742 && real.riskGrade === 'GRADE_C' && real.riskCategory === 'HIGH_RISK' && real.assessmentId === 'abc' && real.assessedAt === '2026-12-01T00:00:00.000Z', real);

  const r = await runPhase60AgreementUat({
    label: 'f6528-scores', tagPrefix: 'f6528',
    onReady: async (ctx) => {
      const { db, rec, borrower, maker, lenders } = ctx;
      // A synthetic ACTIVE listing with stored default-looking values but NO linked assessment.
      const lr = await db.query(`INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
                                 VALUES ($1, $2, $3, 1000000, 12, 'F65-28 probe', 'DRAFT', TRUE) RETURNING id;`, [`BLR-${rec.tag.toUpperCase()}-P`, borrower.authUserId, borrower.participantId]);
      const unassessed = (await db.query(
        `INSERT INTO marketplace_listings (listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code, risk_grade, risk_category, credit_score, internal_score,
           borrower_income_bracket, target_principal_paise, funded_principal_paise, remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
           min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'GRADE_B', 'MODERATE_RISK', 750, 750, '₹50,000 - ₹75,000', 1000000, 0, 1000000, 12, 1500, 1700, 50000, 1000000, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days') RETURNING id;`,
        [String(lr.rows[0].id), borrower.authUserId, borrower.participantId, `F28U${rec.tag.slice(-6).toUpperCase()}`])).rows[0].id;
      const disc = await call(discoveryGet, '/api/v1/marketplace/listings?limit=100', lenders[0].token);
      const items: any[] = disc.json?.data?.listings || disc.json?.listings || disc.json?.data || [];
      const mine = (Array.isArray(items) ? items : []).find((x: any) => String(x.id) === String(unassessed));
      const det = await MarketplaceService.getOpportunityDetails(String(unassessed), lenders[0].authUserId, 'LENDER', db);
      const detOpp = det?.opportunity || det;
      check('A.1 discovery: listing without assessment returns null score/grade/category — not the stored 750 / GRADE_B',
        disc.status === 200 && !!mine && mine.internalScore === null && mine.riskGrade === null && mine.riskCategory === null && mine.borrowerIncomeBracket === null,
        { status: disc.status, found: !!mine, mine: mine && { s: mine.internalScore, g: mine.riskGrade, c: mine.riskCategory } });
      check('A.2 details: same listing shows no score/grade', !!detOpp && detOpp.internalScore === null && detOpp.riskGrade === null, detOpp && { s: detOpp.internalScore, g: detOpp.riskGrade });
      const gradeFiltered = await call(discoveryGet, '/api/v1/marketplace/listings?riskGrade=GRADE_B&limit=100', lenders[0].token);
      const gItems: any[] = gradeFiltered.json?.data?.listings || gradeFiltered.json?.listings || gradeFiltered.json?.data || [];
      check('A.3 grade filter never matches an unassessed listing', gradeFiltered.status === 200 && !(Array.isArray(gItems) ? gItems : []).some((x: any) => String(x.id) === String(unassessed)), { status: gradeFiltered.status });

      // Eligibility without an assessment → GATE-UW-001 fails and creation is refused.
      const lr2 = (await db.query(`INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
                                   VALUES ($1, $2, $3, 1000000, 12, 'F65-28 eligibility', 'APPROVED_FOR_NEXT_STAGE', TRUE) RETURNING id;`, [`BLR-${rec.tag.toUpperCase()}-E`, borrower.authUserId, borrower.participantId])).rows[0].id;
      await db.query(`UPDATE underwriting_assessments SET is_latest = false WHERE auth_user_id = $1;`, [borrower.authUserId]);
      const el1 = await MarketplaceService.evaluateListingEligibility(String(lr2), db);
      const g1 = el1.gateResults.find((g: any) => g.gateId === 'GATE-UW-001');
      let refused = '';
      try { await MarketplaceService.createListingFromLoanRequest({ loanRequestId: String(lr2), actorUserId: maker.authUserId, actorRole: 'OPERATIONS_MAKER' } as any, db); } catch (e: any) { refused = String(e.message); }
      const made = (await db.query(`SELECT COUNT(*)::int AS n FROM marketplace_listings WHERE loan_request_id = $1;`, [String(lr2)])).rows[0].n;
      check('E.1 no assessment → GATE-UW-001 fails, listing creation refused, nothing created', !!g1 && g1.passed === false && el1.eligible === false && refused !== '' && made === 0,
        { gate: g1, refused: refused.slice(0, 120), made });

      // Real assessment → listing carries its exact score and link.
      const app = (await db.query(`INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
                                   VALUES (gen_random_uuid(), $1, 1000000, 12, 'F65-28 eligibility', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION') RETURNING id;`, [borrower.authUserId])).rows[0].id;
      const policy = (await db.query(`SELECT id FROM underwriting_policy_versions LIMIT 1;`)).rows[0]?.id;
      const asm = (await db.query(
        `INSERT INTO underwriting_assessments (id, application_id, auth_user_id, policy_version_id, total_verified_monthly_income_paise, total_other_income_paise, total_monthly_expenses_paise,
           existing_monthly_debt_obligations_paise, indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps, current_disposable_income_paise,
           post_loan_disposable_income_paise, risk_classification, internal_score, recommendation, is_latest)
         VALUES (gen_random_uuid(), $1, $2, $3, 12000000, 0, 3000000, 1000000, 90000, 2500, 2575, 8000000, 7910000, 'MODERATE_RISK', 731, 'APPROVE_RECOMMENDATION', true) RETURNING id;`,
        [app, borrower.authUserId, policy])).rows[0].id;
      const el2 = await MarketplaceService.evaluateListingEligibility(String(lr2), db);
      const g2 = el2.gateResults.find((g: any) => g.gateId === 'GATE-UW-001');
      check('E.2 with a real assessment the gate passes', !!g2 && g2.passed === true, { gate: g2, failures: el2.failureReasons });
      if (el2.eligible) {
        const listing: any = await MarketplaceService.createListingFromLoanRequest({ loanRequestId: String(lr2), actorUserId: maker.authUserId, actorRole: 'OPERATIONS_MAKER' } as any, db);
        const row = (await db.query(`SELECT internal_score, underwriting_assessment_id, risk_category FROM marketplace_listings WHERE loan_request_id = $1;`, [String(lr2)])).rows[0];
        check('E.3 created listing carries the exact assessment score and link', !!listing && Number(row?.internal_score) === 731 && String(row?.underwriting_assessment_id) === String(asm) && row?.risk_category === 'MODERATE_RISK',
          { row });
      } else {
        check('E.3 created listing carries the exact assessment score and link (other gates blocked creation)', false, el2.failureReasons);
      }
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`F65-28 ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  F65-28 no-fabricated-scores suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
