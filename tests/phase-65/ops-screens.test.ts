// Phase 65K: operations screens — reconciliation accounts/runs list endpoints, desk staff labels,
// access control and no personal data on these read models.
import fs from 'fs';
import path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, issueSession } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { GET as desk } from '../../src/app/api/v1/operations/disbursement-desk/route';
import { GET as accounts } from '../../src/app/api/v1/operations/reconciliation/accounts/route';
import { GET as listRuns, POST as runRecon } from '../../src/app/api/v1/operations/reconciliation/runs/route';
import { POST as sandboxStatement } from '../../src/app/api/v1/operations/reconciliation/sandbox-statement/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65OpsScreensTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65K: Operations screens (reconciliation, ledger, desk staff labels)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65K ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const root = path.resolve(__dirname, '../..');
  const shell = fs.readFileSync(path.join(root, 'src/components/admin/AdminAppShell.tsx'), 'utf8');
  const recon = fs.readFileSync(path.join(root, 'src/app/admin/reconciliation/page.tsx'), 'utf8');
  const ledger = fs.readFileSync(path.join(root, 'src/app/admin/ledger/page.tsx'), 'utf8');
  check('65K.1 screens exist and are in the staff navigation; reconciliation actions need typed notes (no pre-filled text)',
    /href: '\/admin\/reconciliation'/.test(shell) && /href: '\/admin\/ledger'/.test(shell)
      && /minLen/.test(recon) && !/notes: '[A-Za-z]/.test(recon) && /trial-balance/.test(ledger) && !/method: 'POST'/.test(ledger));

  const r = await runPhase60AgreementUat({
    label: 'phase65k-ops', tagPrefix: 'p65k',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      const mkStaff = async (role: 'COMPLIANCE' | 'AUDITOR') => {
        const u = (await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`,
          [rec.email(`${role.toLowerCase()}-ops`), role])).rows[0];
        return { authUserId: Number(u.id), token: await issueSession(db, Number(u.id), String(u.id), role) };
      };
      const compliance = await mkStaff('COMPLIANCE');
      const auditor = await mkStaff('AUDITOR');

      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-ops` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'ops screens test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });

      const A = '/api/v1/operations/reconciliation/accounts';
      const [anon, byB, byL, byC, byA] = await Promise.all([call(accounts, A, null), call(accounts, A, borrower.token), call(accounts, A, lenders[0].token), call(accounts, A, compliance.token), call(accounts, A, auditor.token)]);
      const accs: any[] = byC.json?.accounts || [];
      const accText = JSON.stringify(byC.json);
      check('65K.2 accounts endpoint: anonymous 401, customers 403, compliance/auditor 200; masked numbers; environment reported',
        anon.status === 401 && byB.status === 403 && byL.status === 403 && byC.status === 200 && byA.status === 200
          && accs.some((a) => a.id === '1' && a.accountType === 'DISBURSEMENT') && accs.some((a) => a.id === '2' && a.accountType === 'COLLECTION')
          && accs.every((a) => /^XXXX-XXXX-\d{0,4}$/.test(a.accountNumberMasked)) && !/\d{9,}/.test(accText.replace(/"today":"[^"]+"/, '')) && byC.json?.environment === 'SANDBOX',
        { anon: anon.status, b: byB.status, l: byL.status, c: byC.status, a: byA.status, accs });

      await call(sandboxStatement, '/api/v1/operations/reconciliation/sandbox-statement', maker.token, { escrowAccountId: '1', statementDate: today });
      const run = await call(runRecon, '/api/v1/operations/reconciliation/runs', maker.token, { escrowAccountId: '1', businessDate: today });
      const runId = String(run.json?.run?.id ?? '');
      const R = `/api/v1/operations/reconciliation/runs?escrowAccountId=1&businessDate=${today}`;
      const byAud = await call(listRuns, R, auditor.token);
      const byBor = await call(listRuns, R, borrower.token);
      const anonRuns = await call(listRuns, R, null);
      const bad = await call(listRuns, '/api/v1/operations/reconciliation/runs?escrowAccountId=abc', maker.token);
      const found = (byAud.json?.runs || []).find((x: any) => String(x.id) === runId);
      check('65K.3 runs list: auditor sees the new run with open-item count; customers 403; anonymous 401; bad filter 400',
        run.status === 201 && byAud.status === 200 && !!found && typeof found.open_items === 'number' && found.business_date === today
          && byBor.status === 403 && anonRuns.status === 401 && bad.status === 400,
        { run: run.status, aud: byAud.status, found: !!found, bor: byBor.status, anon: anonRuns.status, bad: bad.status });
      const other = await call(listRuns, `/api/v1/operations/reconciliation/runs?escrowAccountId=2&businessDate=${today}`, maker.token);
      check('65K.4 runs list filters by account', other.status === 200 && !(other.json?.runs || []).some((x: any) => String(x.id) === runId), { status: other.status });

      const dk = await call(desk, '/api/v1/operations/disbursement-desk', checker.token);
      const row = (dk.json?.rows || []).find((x: any) => x.agreementId === String(agreementId));
      check('65K.5 desk shows who requested and approved (role + staff number, "(you)" for the viewer)',
        dk.status === 200 && row?.disbursement?.makerLabel === `Operations maker #${maker.authUserId}`
          && row?.disbursement?.checkerLabel === `Operations checker #${checker.authUserId} (you)`,
        { maker: row?.disbursement?.makerLabel, checker: row?.disbursement?.checkerLabel });
      const deskText = JSON.stringify(dk.json);
      check('65K.6 desk exposes no emails, PAN or full account numbers', !/@/.test(deskText) && !/[A-Z]{5}[0-9]{4}[A-Z]/.test(deskText) && !/50100\d{9}/.test(deskText), {});
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65K ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65K ops screens suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
