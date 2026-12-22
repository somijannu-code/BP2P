// Phase 65K: read APIs behind the borrower "Pay EMI" panel and the lender "Repayments received" panel.
import fs from 'fs';
import path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as myInstallments } from '../../src/app/api/v1/borrower/repayments/installments/route';
import { GET as myPayouts } from '../../src/app/api/v1/lender/repayment-payouts/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65RepaymentUiApiTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65K: Borrower Pay-EMI and lender repayments-received APIs');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65K ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const src = (p: string) => fs.readFileSync(path.resolve(__dirname, '../../', p), 'utf8');
  const borrowerPage = src('src/app/borrower/repayments/page.tsx');
  const panel = src('src/components/borrower/BorrowerEmiPaymentsPanel.tsx');
  check('65K.1 borrower page no longer calls the operations-only simulator or shows made-up bank coordinates; panel uses the borrower pay API with confirmation',
    !/servicing\/payments\/simulate|bankscart\.escrow@icici|ICIC0000104/.test(borrowerPage) && /BorrowerEmiPaymentsPanel/.test(borrowerPage)
      && /\/api\/v1\/borrower\/repayments\/pay/.test(panel) && /window\.confirm|<BottomSheet/.test(panel) && /verified bank account/.test(panel) && /Sandbox/.test(panel));

  const r = await runPhase60AgreementUat({
    label: 'phase65k-repayment-ui', tagPrefix: 'p65k',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-ui` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'repayment UI test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });

      const IP = '/api/v1/borrower/repayments/installments';
      const LP = '/api/v1/lender/repayment-payouts';
      const anonI = await call(myInstallments, IP, null);
      const lenderI = await call(myInstallments, IP, lenders[0].token);
      const anonL = await call(myPayouts, LP, null);
      const borrowerL = await call(myPayouts, LP, borrower.token);
      const makerI = await call(myInstallments, IP, maker.token);
      check('65K.2 access: anonymous 401; wrong role 403 (lender→instalments, borrower→payouts, staff→instalments)',
        anonI.status === 401 && anonL.status === 401 && lenderI.status === 403 && borrowerL.status === 403 && makerI.status === 403,
        { anonI: anonI.status, anonL: anonL.status, lenderI: lenderI.status, borrowerL: borrowerL.status, makerI: makerI.status });

      const mine = await call(myInstallments, IP, borrower.token);
      const rows: any[] = mine.json?.installments || [];
      const dbCount = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id WHERE s.agreement_id = $1;`, [agreementId])).rows[0].n;
      check('65K.3 borrower sees exactly their own instalments with ids, amounts and status',
        mine.status === 200 && rows.length === dbCount && dbCount === 12 && rows.every((x) => String(x.agreement_id) === String(agreementId) && x.id && x.outstanding_total_paise && x.status),
        { status: mine.status, rows: rows.length, dbCount });

      const outsider = await createParticipantUser(db, rec, 'BORROWER', 'OUTSIDER_B');
      const outsiderLender = await createParticipantUser(db, rec, 'LENDER', 'OUTSIDER_L');
      const oi = await call(myInstallments, IP, outsider.token);
      check('65K.4 another borrower sees none of these instalments', oi.status === 200 && !(oi.json?.installments || []).some((x: any) => String(x.agreement_id) === String(agreementId)),
        { status: oi.status, n: (oi.json?.installments || []).length });

      const pay = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(rows[0].id), idempotencyKey: `uat-${rec.tag}-ui-emi1` });
      const collId = String(pay.json?.collection?.id ?? '');
      const before = await call(myPayouts, LP, lenders[0].token);
      const pendingMine = (before.json?.payouts || []).filter((x: any) => String(x.agreement_id) === String(agreementId));
      await call(distribute, `/api/v1/operations/collections/${collId}/distribute`, checker.token, {}, { id: collId });
      const l0 = await call(myPayouts, LP, lenders[0].token);
      const l1 = await call(myPayouts, LP, lenders[1].token);
      const s0 = (l0.json?.payouts || []).filter((x: any) => String(x.agreement_id) === String(agreementId));
      const s1 = (l1.json?.payouts || []).filter((x: any) => String(x.agreement_id) === String(agreementId));
      const shares = (await db.query(`SELECT lender_id, amount_paise FROM p2p_collection_payouts WHERE collection_id = $1;`, [collId])).rows;
      const own0 = shares.find((x: any) => String(x.lender_id) === String(lenders[0].participantId));
      check('65K.5 each lender sees only their own share: PENDING before payout, PAID (masked account, date) after',
        pay.status === 201 && pendingMine.length === 1 && pendingMine[0].status === 'PENDING'
          && s0.length === 1 && s1.length === 1 && s0[0].status === 'PAID' && s1[0].status === 'PAID' && String(s0[0].id) !== String(s1[0].id)
          && String(s0[0].amount_paise) === String(own0?.amount_paise) && /^X/.test(String(s0[0].beneficiary_account_masked)) && !!s0[0].paid_on && s0[0].installment_number === 1,
        { pay: pay.status, before: pendingMine.map((x: any) => x.status), s0: s0.map((x: any) => x.status), s1: s1.map((x: any) => x.status) });

      const ol = await call(myPayouts, LP, outsiderLender.token);
      check('65K.6 an unrelated lender sees none of these payouts', ol.status === 200 && !(ol.json?.payouts || []).some((x: any) => String(x.agreement_id) === String(agreementId)),
        { status: ol.status });

      const text = JSON.stringify([mine.json, l0.json, l1.json]);
      check('65K.7 responses carry no full account numbers or PAN', !/50100087654321|50100012345678/.test(text) && !/[A-Z]{5}[0-9]{4}[A-Z]/.test(text));
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65K ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65K repayment UI API suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
