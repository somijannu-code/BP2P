// Phase 65P: staff display names — admin-only set/edit (audited), validation, use on the Disbursement Desk,
// reconciliation items and readiness queue; fallback to role + number; never emails.
import { NextRequest } from 'next/server';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, issueSession } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { GET as getStaff, PATCH as patchStaff } from '../../src/app/api/v1/admin/staff/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { GET as desk } from '../../src/app/api/v1/operations/disbursement-desk/route';
import { POST as importStatement } from '../../src/app/api/v1/operations/reconciliation/statements/route';
import { POST as runRecon } from '../../src/app/api/v1/operations/reconciliation/runs/route';
import { GET as getRun } from '../../src/app/api/v1/operations/reconciliation/runs/[id]/route';
import { POST as propose } from '../../src/app/api/v1/operations/reconciliation/items/[id]/propose/route';
import { POST as approve } from '../../src/app/api/v1/operations/reconciliation/items/[id]/approve/route';
import { GET as loanOps } from '../../src/app/api/v1/admin/loan-operations/route';
import { normalizeDisplayName, staffLabel } from '../../src/lib/admin/staff-names';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

async function patch(token: string | null, body: unknown) {
  const req = new NextRequest('http://localhost:3000/api/v1/admin/staff', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const res = await patchStaff(req);
  return { status: res.status, json: await res.json().catch(() => null) as any };
}

export async function runPhase65StaffDisplayNameTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65P: Staff display names');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65P ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const bad = ['x', 'ops@bankscart.test', 'Robert1', '<b>Ann</b>', 'A'.repeat(81), 'Bell\u0007Name'];
  const rejected = bad.filter((v) => { try { normalizeDisplayName(v); return false; } catch { return true; } });
  check('65P.1 validation: names normalised (spaces, Indian scripts ok); emails, digits, tags, control chars and bad lengths refused',
    normalizeDisplayName('  Priya   Sharma ') === 'Priya Sharma' && normalizeDisplayName('प्रिया शर्मा') === 'प्रिया शर्मा'
      && normalizeDisplayName("D'Souza-Rao") === "D'Souza-Rao" && normalizeDisplayName('') === null && rejected.length === bad.length,
    { rejected: rejected.length, of: bad.length });
  check('65P.2 label falls back to role + number without a name, and marks the viewer',
    staffLabel(7, 'OPERATIONS_MAKER') === 'Operations maker #7' && staffLabel(7, 'OPERATIONS_MAKER', 7, 'Priya Sharma') === 'Priya Sharma (you)'
      && staffLabel(null, 'ADMIN') === null);

  const r = await runPhase60AgreementUat({
    label: 'phase65p-names', tagPrefix: 'p65p',
    onReady: async (ctx) => {
      const { db, rec, borrower, maker, checker, agreementId } = ctx;
      const adminId = Number((await db.query(
        `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', 'ADMIN', 'ACTIVE', TRUE) RETURNING id;`,
        [rec.email('admin-names')])).rows[0].id);
      const admin = await issueSession(db, adminId, String(adminId), 'ADMIN');

      // ---- Admin-only, audited --------------------------------------------------------------------------
      const byMaker = await patch(maker.token, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Self Named' });
      const byBorrower = await patch(borrower.token, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Hacker Name' });
      const anon = await patch(null, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Anon Name' });
      check('65P.3 only an admin can set names (maker 403, borrower 403, anonymous 401)', byMaker.status === 403 && byBorrower.status === 403 && anon.status === 401,
        { maker: byMaker.status, borrower: byBorrower.status, anon: anon.status });

      const invalid = await patch(admin, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'maker@bankscart.test' });
      const onCustomer = await patch(admin, { targetAuthUserId: borrower.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Customer Name' });
      const setMaker = await patch(admin, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: '  Priya   Sharma ' });
      const setChecker = await patch(admin, { targetAuthUserId: checker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Arjun Mehta' });
      const audit = (await db.query(`SELECT details FROM audit_events WHERE action_type = 'STAFF_DISPLAY_NAME_UPDATED' AND target_entity_id = $1 ORDER BY id DESC LIMIT 1;`, [String(maker.authUserId)])).rows[0];
      const det = typeof audit?.details === 'string' ? JSON.parse(audit.details) : audit?.details;
      check('65P.4 admin sets names (normalised); invalid name 400; customers cannot be given a staff name (404); change audited with old and new value',
        invalid.status === 400 && invalid.json?.code === 'INVALID_DISPLAY_NAME' && onCustomer.status === 404
          && setMaker.status === 200 && setMaker.json?.user?.display_name === 'Priya Sharma' && setChecker.status === 200
          && det?.displayName === 'Priya Sharma' && det?.previousDisplayName === null,
        { invalid: invalid.status, customer: onCustomer.status, set: setMaker.status, audit: det });

      let dbRefused = false;
      try { await db.query(`UPDATE auth_users SET display_name = 'Borrower Name' WHERE id = $1;`, [borrower.authUserId]); } catch { dbRefused = true; }
      const dir = await getStaff(new NextRequest('http://localhost:3000/api/v1/admin/staff', { headers: { authorization: `Bearer ${admin}` } }));
      const dirJson: any = await dir.json();
      check('65P.5 database refuses a display name on a customer account; staff directory returns names',
        dbRefused && dir.status === 200 && (dirJson.staff || []).some((u: any) => String(u.id) === String(maker.authUserId) && u.display_name === 'Priya Sharma'),
        { dbRefused, dir: dir.status });

      // ---- Desk shows names --------------------------------------------------------------------------------
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-names` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'names test approval' }, { id: dId });
      const dk = await call(desk, '/api/v1/operations/disbursement-desk', checker.token);
      const row = (dk.json?.rows || []).find((x: any) => x.agreementId === String(agreementId));
      check('65P.6 Disbursement Desk shows "Priya Sharma" and "Arjun Mehta (you)"',
        dk.status === 200 && row?.disbursement?.makerLabel === 'Priya Sharma' && row?.disbursement?.checkerLabel === 'Arjun Mehta (you)',
        { maker: row?.disbursement?.makerLabel, checker: row?.disbursement?.checkerLabel });

      // Clearing a name falls back to the role label.
      const clear = await patch(admin, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: '' });
      const dk2 = await call(desk, '/api/v1/operations/disbursement-desk', checker.token);
      const row2 = (dk2.json?.rows || []).find((x: any) => x.agreementId === String(agreementId));
      check('65P.7 clearing a name falls back to "Operations maker #N"', clear.status === 200 && clear.json?.user?.display_name === null
        && row2?.disbursement?.makerLabel === `Operations maker #${maker.authUserId}`, { label: row2?.disbursement?.makerLabel });
      await patch(admin, { targetAuthUserId: maker.authUserId, action: 'SET_DISPLAY_NAME', displayName: 'Priya Sharma' });

      // ---- Reconciliation items show who proposed / resolved -------------------------------------------------
      const today = istBusinessDate();
      const R = '/api/v1/operations/reconciliation';
      const lastBal = (await db.query(`SELECT balance_paise FROM escrow_statement_lines WHERE escrow_account_id = 1 ORDER BY value_date DESC, id DESC LIMIT 1;`)).rows[0]?.balance_paise ?? '5000000000';
      const stray = `NAMES-${rec.tag}`;
      await call(importStatement, `${R}/statements`, maker.token, { escrowAccountId: '1', statementDate: today, lines: [
        { refNumber: stray, valueDate: today, narration: 'UNIDENTIFIED NEFT CR', debitPaise: '0', creditPaise: '1234', balancePaise: (BigInt(lastBal) + 1234n).toString() },
      ] });
      const run = await call(runRecon, `${R}/runs`, maker.token, { escrowAccountId: '1', businessDate: today });
      const runId = String(run.json?.run?.id ?? '');
      const items0 = (await call(getRun, `${R}/runs/${runId}`, checker.token, undefined, { id: runId })).json?.items || [];
      const item = items0.find((x: any) => x.bank_reference === stray);
      await call(propose, `${R}/items/${item?.id}/propose`, maker.token, { action: 'ACCEPT_WITH_EXPLANATION', notes: 'Test credit from bank, explained' }, { id: String(item?.id) });
      await call(approve, `${R}/items/${item?.id}/approve`, checker.token, { notes: 'verified with bank' }, { id: String(item?.id) });
      const got = await call(getRun, `${R}/runs/${runId}`, checker.token, undefined, { id: runId });
      const done = (got.json?.items || []).find((x: any) => x.bank_reference === stray);
      check('65P.8 reconciliation item shows proposer and resolver by name',
        done?.proposed_by_label === 'Priya Sharma' && done?.resolved_by_label === 'Arjun Mehta (you)', { proposer: done?.proposed_by_label, resolver: done?.resolved_by_label });

      const lo = await call(loanOps, '/api/v1/admin/loan-operations', admin);
      const texts = [JSON.stringify(dk.json), JSON.stringify(got.json)].join(' ');
      check('65P.9 desk and reconciliation responses contain no email addresses; readiness queue exposes maker names, not emails',
        !/@[a-z0-9-]+\.[a-z]/i.test(texts) && lo.status === 200 && !/"email"/.test(JSON.stringify(lo.json?.readinessEvaluations || [])),
        { emailInDesk: /@[a-z0-9-]+\.[a-z]/i.test(JSON.stringify(dk.json)), emailInRecon: /@[a-z0-9-]+\.[a-z]/i.test(JSON.stringify(got.json)), loanOps: lo.status });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65P ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65P staff display names suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
