// Phase 87 — business-continuity servicing register (RBI NBFC-P2P Directions 2025 paras 9(4), 56 and 58).
// Runs the real loan journey (Phase 61 UAT: agreement, payout, schedule, EMIs) on PGlite, builds the register,
// checks it against the database, and exercises the dual-control export routes. Synthetic data only.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { spawnSync } from 'child_process';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { UatRecorder, call, createStaff, newTag, disableUatData } from '../../scripts/uat/uat-kit';
import {
  buildServicingRegister, encryptRegister, openRegister, parseRegisterKey, readRegisterHeader, recheckRegister, registerToCsv,
  keyFingerprint, REGISTER_SCHEMA, type ServicingRegister,
} from '../../src/lib/bcp/servicing-register';
import { groupKey } from '../../src/lib/bcp/register-exports';
import { GET as getRegister } from '../../src/app/api/v1/admin/bcp-register/route';
import { POST as requestExport } from '../../src/app/api/v1/admin/bcp-register/exports/route';
import { POST as decideExport } from '../../src/app/api/v1/admin/bcp-register/exports/[id]/decision/route';
import { POST as downloadExport } from '../../src/app/api/v1/admin/bcp-register/exports/[id]/download/route';
import { ADMIN_PAGE_ACCESS } from '../../src/lib/admin/page-access';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const big = (v: unknown) => BigInt((v as any) ?? 0);

async function postRaw(handler: any, p: string, token: string, params: Record<string, string>) {
  const req = new NextRequest(`http://localhost:3000${p}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  const res: Response = await handler(req, { params: Promise.resolve(params) });
  const buf = Buffer.from(await res.arrayBuffer());
  let json: any = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; }
  return { status: res.status, buf, headers: res.headers, json };
}

/** A small, consistent register used to test the offline tool and the CSV output in isolation. */
function syntheticRegister(): ServicingRegister {
  const inst = (n: number, due: string, p: number, i: number, paid: boolean) => ({
    number: n, dueDate: due, openingPrincipalPaise: '0', principalPaise: String(p), interestPaise: String(i), totalPaise: String(p + i),
    paidPrincipalPaise: paid ? String(p) : '0', paidInterestPaise: paid ? String(i) : '0', paidTotalPaise: paid ? String(p + i) : '0',
    outstandingPrincipalPaise: paid ? '0' : String(p), outstandingInterestPaise: paid ? '0' : String(i), outstandingTotalPaise: paid ? '0' : String(p + i),
    status: paid ? 'PAID' : 'SCHEDULED', dpd: 0, lastPaymentDate: paid ? due : null,
  });
  const share = (id: string, lent: number) => ({
    lenderParticipantId: id, commitmentId: null, shareBps: (lent * 10000) / 100000, principalLentPaise: String(lent), monthlyEmiSharePaise: '0',
    principalReceivedPaise: '0', interestReceivedPaise: '0', paidToLenderPaise: '0', awaitingPayoutPaise: '0', outstandingPrincipalPaise: String(lent),
    writtenOffPrincipalPaise: '0', writtenOffInterestPaise: '0', recoveredAfterWriteOffPaise: '0',
  });
  const person = (id: string, type: string, name: string) => ({
    participantId: id, type, name, mobile: '9000000001', mobileConfirmed: true, email: `${id}@example.test`, status: 'ACTIVE', preferredLanguage: 'en', panMasked: 'XXXXX1234X',
    address: null, bankAccount: { accountMasked: 'XXXXXX4321', ifsc: 'TEST0000001', holderName: name, verifiedBy: 'sandbox' }, nominee: null,
  });
  return {
    header: {
      schema: REGISTER_SCHEMA, generatedAt: '2026-12-23T00:00:00.000Z', asOfDate: '2026-12-23', environment: 'sandbox', purpose: 'BCP_DRILL', exportId: 'synthetic',
      counts: { liveLoans: 1, closedLoans: 0, participants: 3, installments: 2, lenderShares: 2 },
      totals: { outstandingPrincipalPaise: '50000', outstandingInterestPaise: '500', outstandingTotalPaise: '50500', overduePaise: '0', awaitingPayoutToLendersPaise: '0', moneyInTransitPaise: '0', escrowReconciledBalancePaise: '0' },
      reconciliation: { ok: true, issues: [], notes: [] }, limitations: [],
    },
    participants: [person('1', 'BORROWER', '=HYPERLINK("http://example.test","click")'), person('2', 'INDIVIDUAL_LENDER', 'Lender One'), person('3', 'INDIVIDUAL_LENDER', 'Lender Two')],
    loans: [{
      agreementId: '10', agreementUuid: null, agreementNumber: 'AGR-SYN-1', servicingStatus: 'ACTIVE', borrowerParticipantId: '1', disbursedOn: '2026-11-01',
      disbursedNetPaise: '100000', principalPaise: '100000', interestRateBps: 1200, aprBps: 1350, tenureMonths: 2, monthlyEmiPaise: '50750', totalRepaymentPaise: '101500',
      originationFeePaise: '0', emiDay: 5, maturityDate: '2027-01-05',
      schedule: { status: 'ACTIVE', totalPrincipalPaise: '100000', totalInterestPaise: '1500', paidPrincipalPaise: '50000', paidInterestPaise: '1000', outstandingPrincipalPaise: '50000', outstandingInterestPaise: '500', outstandingTotalPaise: '50500',
        installments: [inst(1, '2026-12-05', 50000, 1000, true), inst(2, '2027-01-05', 50000, 500, false)] },
      overdue: { oldestUnpaidDueDate: '2027-01-05', dpd: 0, overduePaise: '0' }, nextDue: { dueDate: '2027-01-05', amountPaise: '50500' }, writeOff: null,
      lenders: [share('2', 60000), share('3', 40000)],
      agreement: { versionNumber: 1, contentHash: 'abc', text: 'Loan agreement text', terms: null }, kfs: null, acceptances: [],
    }],
    closedLoans: [],
    moneyInTransit: { lenderPayinsHeld: [], collectionsNotDistributed: [], lenderPayoutsPending: [], coolingOffPayoutsPlanned: [] },
    escrowAccounts: [],
  };
}

export async function runPhase87BcpRegisterTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 87: business-continuity servicing register (RBI P2P Directions 2025 paras 56 and 58)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`87 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- 1. A real loan: agreement, payout, schedule, EMIs (Phase 61 journey) -------------------------------
  const s61 = await runPhase61ServicingUat({ label: 'phase87-bcp' });
  check('87.0 the Phase 61 loan journey ran (payout, schedule, EMIs)', s61.outcome === 'PASS', s61.steps.filter((x) => x.status === 'FAIL').map((x) => x.name));
  const db: any = await PostgresConnectionManager.getClient();
  const agreementId = String((await db.query(`SELECT id FROM p2p_loan_agreements WHERE status = 'DISBURSED' ORDER BY id DESC LIMIT 1;`)).rows[0]?.id || '');
  const ag = (await db.query(`SELECT agreement_number, principal_amount_paise, tenure_months, borrower_id, current_version_number FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0] || {};
  const parts = (await db.query(
    `SELECT lp.lender_id, lp.committed_amount_paise FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreement_versions v ON v.id = lp.agreement_version_id AND v.version_number = $2
      WHERE lp.agreement_id = $1;`, [agreementId, ag.current_version_number])).rows;
  const attr = new Map<string, any>((await db.query(
    `SELECT lender_id, SUM(principal_share_paise) AS p, SUM(interest_share_paise) AS i FROM p2p_lender_repayment_attributions
      WHERE agreement_id = $1 AND attribution_status = 'ATTRIBUTED' GROUP BY lender_id;`, [agreementId])).rows.map((r: any) => [String(r.lender_id), r]));
  const ver = (await db.query(`SELECT content_hash FROM p2p_loan_agreement_versions WHERE agreement_id = $1 AND version_number = $2;`, [agreementId, ag.current_version_number])).rows[0];

  // ---- 2. The register, checked against the database -------------------------------------------------------
  // The UAT clean-up cancels its loan's schedule (so test loans don't show as live). Make it live again inside a
  // transaction that is rolled back, and build the register there; then tamper with it and build again.
  const ROLLBACK = new Error('P87_ROLLBACK');
  let built: ServicingRegister | null = null;
  let tampered: ServicingRegister | null = null;
  let confirmedReg: ServicingRegister | null = null;
  try {
    await db.withTransaction(async (tx: any) => {
      await tx.query(`UPDATE p2p_repayment_schedules SET status = 'ACTIVE' WHERE agreement_id = $1;`, [agreementId]);
      built = await buildServicingRegister(tx, { purpose: 'BCP_DRILL', exportId: 'p87' });
      await tx.query(`UPDATE participants SET mobile_confirmed_at = NOW() WHERE id = $1;`, [ag.borrower_id]);
      confirmedReg = await buildServicingRegister(tx, { purpose: 'BCP_DRILL' });
      // The last instalment is still unpaid; keep the row's own arithmetic consistent so only the loan-level check fails.
      await tx.query(
        `UPDATE p2p_repayment_installments
            SET scheduled_principal_paise = scheduled_principal_paise + 100, total_installment_paise = total_installment_paise + 100,
                outstanding_principal_paise = outstanding_principal_paise + 100, outstanding_total_paise = outstanding_total_paise + 100
          WHERE agreement_id = $1 AND installment_number = (SELECT MAX(installment_number) FROM p2p_repayment_installments WHERE agreement_id = $1);`, [agreementId]);
      await tx.query(`UPDATE p2p_loan_agreement_lender_participations SET share_bps = share_bps - 1 WHERE id = (SELECT MIN(id) FROM p2p_loan_agreement_lender_participations WHERE agreement_id = $1);`, [agreementId]);
      tampered = await buildServicingRegister(tx, { purpose: 'BCP_DRILL' });
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  const reg = built as unknown as ServicingRegister;
  const loan = reg.loans.find((l) => l.agreementId === agreementId);
  const ref = String(ag.agreement_number || '');
  check('87.1 the register carries the live loan with its terms and every instalment',
    !!loan && loan.principalPaise === String(ag.principal_amount_paise) && loan.agreementNumber === ref &&
    loan.schedule.installments.length === Number(ag.tenure_months) && loan.maturityDate === loan.schedule.installments[loan.schedule.installments.length - 1]?.dueDate,
    { found: !!loan, installments: loan?.schedule.installments.length, tenure: ag.tenure_months, inClosed: reg.closedLoans.some((c) => c.agreementId === agreementId),
      diag: !loan ? (await db.query(`SELECT a.status, (SELECT string_agg(status, ',') FROM p2p_disbursements d WHERE d.agreement_id = a.id) AS disb,
        (SELECT string_agg(status, ',') FROM p2p_repayment_schedules s WHERE s.agreement_id = a.id) AS sched FROM p2p_loan_agreements a WHERE a.id = $1;`, [agreementId])).rows[0] : null,
      liveIds: reg.loans.map((l) => l.agreementId).slice(0, 5), agreementId });
  const instPrincipal = (loan?.schedule.installments || []).reduce((t, i) => t + big(i.principalPaise), 0n);
  const lent = (loan?.lenders || []).reduce((t, x) => t + big(x.principalLentPaise), 0n);
  const bps = (loan?.lenders || []).reduce((t, x) => t + x.shareBps, 0);
  check('87.2 instalment principal and lender shares add up to the loan, and none of its checks failed',
    instPrincipal === big(ag.principal_amount_paise) && lent === big(ag.principal_amount_paise) && bps === 10000 &&
    (loan?.lenders.length || 0) === parts.length && !reg.header.reconciliation.issues.some((x) => x.includes(ref)),
    { instPrincipal, lent, bps, issues: reg.header.reconciliation.issues.filter((x) => x.includes(ref)) });
  const lenderMismatch = (loan?.lenders || []).filter((x) => {
    const a = attr.get(x.lenderParticipantId);
    return x.principalReceivedPaise !== String(big(a?.p)) || x.interestReceivedPaise !== String(big(a?.i));
  });
  check("87.3 each lender's principal and interest received match the repayment attributions", lenderMismatch.length === 0 && attr.size > 0, { lenderMismatch, attr: attr.size });
  check('87.4 the agreement text and its fingerprint are included', !!loan?.agreement.text && (loan?.agreement.text || '').length > 200 && loan?.agreement.contentHash === ver?.content_hash,
    { textLength: loan?.agreement.text?.length, hash: loan?.agreement.contentHash === ver?.content_hash });
  const people = new Map(reg.participants.map((p) => [p.participantId, p]));
  const dbPeople = (await db.query(`SELECT id, mobile_number, email FROM participants WHERE id = ANY($1::bigint[]);`, [[String(ag.borrower_id), ...parts.map((p: any) => String(p.lender_id))]])).rows;
  const contactsOk = dbPeople.length === 1 + parts.length && dbPeople.every((p: any) => people.get(String(p.id))?.mobile === p.mobile_number && people.get(String(p.id))?.email === p.email);
  const unmasked = reg.participants.filter((p) => /^\d{9,18}$/.test(p.bankAccount?.accountMasked || '') || /^[A-Z]{5}\d{4}[A-Z]$/.test(p.panMasked || ''));
  check('87.5 contacts for the borrower and every lender are included; bank and PAN details are masked only', contactsOk && unmasked.length === 0, { contactsOk, unmasked: unmasked.length });
  // Phase 89B: a well-formed number is not a complete contact until the customer has confirmed it with a code.
  const someone = String(ag.borrower_id);
  const noted = (r: any) => r.header.reconciliation.notes.some((n: string) => /^mobile not confirmed for/.test(n) && new RegExp(`\\b${someone}\\b`).test(n));
  check('87.5b an unconfirmed mobile is reported as "mobile not confirmed", and stops being reported once confirmed',
    people.get(someone)?.mobileConfirmed === false && noted(reg) && !noted(confirmedReg) && (confirmedReg as any).participants.find((p: any) => p.participantId === someone)?.mobileConfirmed === true, reg.header.reconciliation.notes);
  const collections = Number((await db.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE status IN ('RECEIVED', 'DISTRIBUTING');`)).rows[0].n);
  const transit = reg.moneyInTransit.lenderPayinsHeld.reduce((t, x) => t + big(x.amountPaise), 0n) + reg.moneyInTransit.collectionsNotDistributed.reduce((t, x) => t + big(x.amountPaise), 0n) + reg.moneyInTransit.coolingOffPayoutsPlanned.reduce((t, x) => t + big(x.amountPaise), 0n);
  check('87.6 money in transit lists what the database holds and the header total adds it up (payouts pending are not counted twice)',
    reg.moneyInTransit.collectionsNotDistributed.length === collections && reg.header.totals.moneyInTransitPaise === String(transit), { collections, listed: reg.moneyInTransit.collectionsNotDistributed.length });

  // The tampered copy (same transaction, rolled back): the reconciliation must notice.
  const tIssues = ((tampered as ServicingRegister | null)?.header.reconciliation.issues || []).filter((x) => x.includes(ref));
  check('87.7 a schedule that does not add up, or lender shares that are not 100%, are reported (and the register says it did not reconcile)',
    tIssues.some((x) => /instalment principal adds up/.test(x)) && tIssues.some((x) => /share percentages add up to 99\.99%/.test(x)) && (tampered as any)?.header.reconciliation.ok === false, tIssues);

  const after = (await db.query(
    `SELECT (SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1 ORDER BY id DESC LIMIT 1) AS sched,
            (SELECT COALESCE(SUM(scheduled_principal_paise), 0) FROM p2p_repayment_installments WHERE agreement_id = $1) AS principal,
            (SELECT COALESCE(SUM(share_bps), 0) FROM p2p_loan_agreement_lender_participations lp JOIN p2p_loan_agreement_versions v ON v.id = lp.agreement_version_id AND v.version_number = $2 WHERE lp.agreement_id = $1) AS bps;`,
    [agreementId, ag.current_version_number])).rows[0] || {};
  check('87.7a building the register changed nothing, and the test changes were rolled back',
    after.sched === 'CANCELLED' && big(after.principal) === big(ag.principal_amount_paise) && Number(after.bps) === 10000, after);

  // ---- 3. The encrypted file ---------------------------------------------------------------------------
  const enc = encryptRegister(reg);
  const opened = openRegister(enc.file, parseRegisterKey(groupKey(enc.keyHex)));
  check('87.8 the file opens with its key (also typed in groups) and gives back exactly the same register',
    JSON.stringify(opened.register) === JSON.stringify(reg) && opened.header.plaintextSha256 === enc.plaintextSha256 && enc.keyFingerprint === keyFingerprint(enc.key));
  const refused = (f: () => unknown) => { try { f(); return false; } catch (e) { return /REGISTER_(OPEN_FAILED|FILE_INVALID)/.test((e as Error).message); } };
  const flipped = Buffer.from(enc.file); flipped[flipped.length - 5] ^= 0x01;
  const hdrLen = enc.file.readUInt32BE(8);
  const reheadered = Buffer.from(enc.file); reheadered[12 + Math.floor(hdrLen / 2)] ^= 0x01;
  check('87.9 a wrong key, one changed byte of the file, or a changed header are all refused',
    refused(() => openRegister(enc.file, crypto.randomBytes(32))) && refused(() => openRegister(flipped, enc.key)) && refused(() => openRegister(reheadered, enc.key)) && refused(() => readRegisterHeader(Buffer.from('not a register'))));
  const headerText = JSON.stringify(readRegisterHeader(enc.file));
  const pii = dbPeople.flatMap((p: any) => [p.mobile_number, p.email]).filter(Boolean);
  check('87.10 the unencrypted file header holds no personal data, and the ciphertext does not either',
    pii.length > 0 && !pii.some((x: string) => headerText.includes(x) || enc.file.includes(Buffer.from(x))), headerText.slice(0, 200));

  // ---- 4. Spreadsheet output and the offline tool ----------------------------------------------------------
  const csvs = registerToCsv(reg);
  const instRows = csvs['installments.csv'].split('\r\n').filter((l) => l.includes(`"${ref}"`)).length;
  check('87.11 the CSV files list the loan, all its instalments and its lender shares', csvs['loans.csv'].includes(`"${ref}"`) && instRows === Number(ag.tenure_months) && csvs['lender_shares.csv'].split('\r\n').filter((l) => l.includes(`"${ref}"`)).length === parts.length, { instRows });
  const syn = syntheticRegister();
  const synCsv = registerToCsv(syn);
  check('87.12 a value that looks like a spreadsheet formula is neutralised in the CSV files', synCsv['participants.csv'].includes(`"'=HYPERLINK(""http://example.test"",""click"")"`) && !/,"=/.test(synCsv['participants.csv']));
  const missingBorrower = JSON.parse(JSON.stringify(syn)) as ServicingRegister;
  missingBorrower.participants = missingBorrower.participants.filter((p) => p.participantId !== '1');
  check('87.13 the re-check confirms a sound register and catches a missing contact or a changed total',
    recheckRegister(syn).length === 0 && recheckRegister(missingBorrower).some((x) => /borrower contact missing/.test(x)) &&
    recheckRegister({ ...syn, header: { ...syn.header, totals: { ...syn.header.totals, outstandingPrincipalPaise: '1' } } }).some((x) => /outstanding principal/.test(x)));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p87-'));
  const synEnc = encryptRegister(syn);
  fs.writeFileSync(path.join(tmp, 'r.bksreg'), synEnc.file);
  fs.writeFileSync(path.join(tmp, 'key.txt'), groupKey(synEnc.keyHex) + '\n');
  const tool = (out: string, keyFile = path.join(tmp, 'key.txt')) => spawnSync(process.execPath, [require.resolve('tsx/cli'), path.join(ROOT, 'scripts/ops/bcp-register-open.ts'), '--in', path.join(tmp, 'r.bksreg'), '--out', out, '--key-file', keyFile], { encoding: 'utf8', cwd: ROOT, timeout: 60000 });
  const ok = tool(path.join(tmp, 'out'));
  const written = fs.existsSync(path.join(tmp, 'out')) ? fs.readdirSync(path.join(tmp, 'out')).sort() : [];
  fs.writeFileSync(path.join(tmp, 'bad.txt'), crypto.randomBytes(32).toString('hex'));
  const badKey = tool(path.join(tmp, 'out2'), path.join(tmp, 'bad.txt'));
  const inRepo = tool(path.join(ROOT, 'tmp-p87-should-not-exist'));
  check('87.14 the offline tool opens a file with its key, writes the JSON and CSV files, and refuses a wrong key or a folder inside the repo',
    ok.status === 0 && written.includes('register.json') && written.includes('installments.csv') && written.includes('participants.csv') &&
    badKey.status !== 0 && /wrong key/.test(badKey.stderr) && !fs.existsSync(path.join(tmp, 'out2', 'register.json')) &&
    inRepo.status !== 0 && /outside the repository/.test(inRepo.stderr) && !fs.existsSync(path.join(ROOT, 'tmp-p87-should-not-exist')),
    { ok: [ok.status, ok.stderr.slice(0, 200)], written, badKey: [badKey.status, badKey.stderr.slice(0, 120)], inRepo: [inRepo.status, inRepo.stderr.slice(0, 120)] });
  fs.rmSync(tmp, { recursive: true, force: true });

  // ---- 5. Dual control through the API ------------------------------------------------------------------
  const regNow = await buildServicingRegister(db, { purpose: 'BCP_DRILL' });
  const rec = new UatRecorder(newTag('p87'));
  try {
    const admin = await createStaff(db, rec, 'ADMIN' as any);
    const compliance = await createStaff(db, rec, 'COMPLIANCE' as any);
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const auditor = await createStaff(db, rec, 'AUDITOR' as any);
    const opsMaker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const P = '/api/v1/admin/bcp-register';

    const asAuditor = await call(getRegister, P, auditor.token);
    const asOpsMaker = await call(getRegister, P, opsMaker.token);
    check('87.15 auditors see the counts and the list but cannot ask or approve; other operations roles cannot open it',
      asAuditor.status === 200 && asAuditor.json?.viewer?.canRequest === false && asAuditor.json?.viewer?.canApprove === false &&
      typeof asAuditor.json?.preview?.counts?.liveLoans === 'number' && asOpsMaker.status === 403, { auditor: asAuditor.status, opsMaker: asOpsMaker.status });
    const previewText = JSON.stringify(asAuditor.json);
    check('87.16 the screen data holds no personal details', pii.length > 0 && !pii.some((x: string) => previewText.includes(x)));

    const notes = 'Monthly continuity drill for the sandbox loan book';
    const byChecker = await call(requestExport, `${P}/exports`, checker.token, { purpose: 'BCP_DRILL', recipient: 'Compliance team', notes });
    const handover = await call(requestExport, `${P}/exports`, admin.token, { purpose: 'SUCCESSOR_SERVICER_HANDOVER', recipient: 'Backup servicer Ltd', notes });
    const shortNote = await call(requestExport, `${P}/exports`, admin.token, { purpose: 'BCP_DRILL', recipient: 'Compliance team', notes: 'short' });
    check('87.17 only ADMIN or COMPLIANCE can ask; a successor-servicer handover is refused (paras 33, 48, 56, 58); a short note is refused',
      byChecker.status === 403 && handover.status === 403 && handover.json?.code === 'BCP_HANDOVER_NOT_AUTHORISED' && /para/.test(handover.json?.error || '') && shortNote.status === 400,
      { byChecker: byChecker.status, handover: [handover.status, handover.json?.code], shortNote: shortNote.status });

    const asked = await call(requestExport, `${P}/exports`, admin.token, { purpose: 'BCP_DRILL', recipient: 'Compliance team', notes });
    const again = await call(requestExport, `${P}/exports`, admin.token, { purpose: 'REGULATOR_INSPECTION', recipient: 'RBI inspection team', notes });
    const id = String(asked.json?.export?.id || '');
    check('87.18 a request waits for approval; the same person cannot ask twice while one is waiting',
      asked.status === 201 && asked.json?.export?.status === 'PENDING_APPROVAL' && again.status === 409 && again.json?.code === 'BCP_REQUEST_ALREADY_PENDING', { asked: asked.status, again: again.status });

    const dPath = `${P}/exports/${id}/decision`;
    const self = await call(decideExport, dPath, admin.token, { decision: 'APPROVE', notes: 'Approving my own request' }, { id });
    const byAuditor = await call(decideExport, dPath, auditor.token, { decision: 'APPROVE', notes: 'Auditor trying to approve' }, { id });
    const early = await postRaw(downloadExport, `${P}/exports/${id}/download`, admin.token, { id });
    check('87.19 the requester cannot approve their own request, an auditor cannot approve, and nothing can be downloaded before approval',
      self.status === 403 && self.json?.code === 'BCP_SELF_APPROVAL_BLOCKED' && byAuditor.status === 403 && early.status === 409 && early.json?.code === 'BCP_FILE_NOT_AVAILABLE',
      { self: [self.status, self.json?.code], byAuditor: byAuditor.status, early: [early.status, early.json?.code] });

    const approved = await call(decideExport, dPath, checker.token, { decision: 'APPROVE', notes: 'Checked the purpose and the holder' }, { id });
    const key = String(approved.json?.key || '');
    const keyHex = key.replace(/\s/g, '');
    const row = (await db.query(`SELECT * FROM bcp_register_exports WHERE id = $1;`, [id])).rows[0] || {};
    const rowText = JSON.stringify(row, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('hex') : typeof v === 'bigint' ? v.toString() : v));
    check('87.20 a different person approves: the register is built and encrypted, and the key is returned once and never stored',
      approved.status === 200 && approved.json?.export?.status === 'READY' && /^[0-9a-f]{64}$/.test(keyHex) && approved.json?.export?.keyFingerprint === keyFingerprint(Buffer.from(keyHex, 'hex')) &&
      !!row.ciphertext && !rowText.includes(keyHex) && Number(row.live_loans_count) === regNow.loans.length && row.checker_user_id !== null && String(row.checker_user_id) !== String(row.maker_user_id),
      { status: approved.status, exportStatus: approved.json?.export?.status, keyOk: /^[0-9a-f]{64}$/.test(keyHex), stored: rowText.includes(keyHex) });
    const listed = await call(getRegister, P, compliance.token);
    const listedRow = (listed.json?.exports || []).find((x: any) => x.id === id);
    const twice = await call(decideExport, dPath, compliance.token, { decision: 'APPROVE', notes: 'Approving a second time' }, { id });
    check('87.21 the key is not shown again: not in the list, and a second decision is refused',
      listed.status === 200 && !!listedRow && !JSON.stringify(listed.json).includes(keyHex) && twice.status === 409 && twice.json?.code === 'BCP_EXPORT_NOT_PENDING', { twice: twice.status });

    const byOther = await postRaw(downloadExport, `${P}/exports/${id}/download`, compliance.token, { id });
    const byCheckerDl = await postRaw(downloadExport, `${P}/exports/${id}/download`, checker.token, { id });
    const dl = await postRaw(downloadExport, `${P}/exports/${id}/download`, admin.token, { id });
    const opened2 = dl.status === 200 ? openRegister(dl.buf, Buffer.from(keyHex, 'hex')) : null;
    const rowAfter = (await db.query(`SELECT status, download_count, ciphertext_sha256, export_uuid FROM bcp_register_exports WHERE id = $1;`, [id])).rows[0] || {};
    check('87.22 only the requester can download; the file matches its recorded hash and opens with the approver\u2019s key',
      byOther.status === 403 && byOther.json?.code === 'BCP_DOWNLOAD_NOT_ALLOWED' && byCheckerDl.status === 403 && dl.status === 200 &&
      crypto.createHash('sha256').update(dl.buf).digest('hex') === rowAfter.ciphertext_sha256 && dl.headers.get('x-content-sha256') === rowAfter.ciphertext_sha256 &&
      opened2?.register.header.exportId === String(rowAfter.export_uuid) && rowAfter.status === 'DOWNLOADED' && Number(rowAfter.download_count) === 1,
      { byOther: byOther.status, byChecker: byCheckerDl.status, dl: dl.status, status: rowAfter.status });

    const audits = (await db.query(`SELECT action_type, actor_id, details FROM audit_events WHERE target_entity_type = 'BCP_REGISTER_EXPORT' AND target_entity_id = $1 ORDER BY id;`, [id])).rows;
    const auditText = JSON.stringify(audits);
    check('87.23 the request, approval and download are in the audit log, with counts and hashes but no key and no personal details',
      ['BCP_REGISTER_REQUESTED', 'BCP_REGISTER_APPROVED', 'BCP_REGISTER_DOWNLOADED'].every((t) => audits.some((a: any) => a.action_type === t)) &&
      !auditText.includes(keyHex) && !pii.some((x: string) => auditText.includes(x)) && /keyFingerprint/.test(auditText),
      audits.map((a: any) => a.action_type));

    // Rejection, then expiry
    const asked2 = await call(requestExport, `${P}/exports`, compliance.token, { purpose: 'REGULATOR_INSPECTION', recipient: 'RBI inspection team', notes });
    const id2 = String(asked2.json?.export?.id || '');
    const rejected = await call(decideExport, `${P}/exports/${id2}/decision`, admin.token, { decision: 'REJECT', notes: 'No inspection is scheduled' }, { id: id2 });
    const row2 = (await db.query(`SELECT status, ciphertext FROM bcp_register_exports WHERE id = $1;`, [id2])).rows[0] || {};
    check('87.24 a rejected request builds nothing', rejected.status === 200 && rejected.json?.key === null && row2.status === 'REJECTED' && !row2.ciphertext, { status: row2.status });
    await db.query(`UPDATE bcp_register_exports SET expires_at = NOW() - interval '1 minute' WHERE id = $1;`, [id]);
    const afterExpiry = await call(getRegister, P, auditor.token);
    const gone = (await db.query(`SELECT status, ciphertext FROM bcp_register_exports WHERE id = $1;`, [id])).rows[0] || {};
    const dlExpired = await postRaw(downloadExport, `${P}/exports/${id}/download`, admin.token, { id });
    check('87.25 an expired file is removed and can no longer be downloaded',
      afterExpiry.status === 200 && gone.status === 'EXPIRED' && !gone.ciphertext && dlExpired.status === 409, { status: gone.status, dl: dlExpired.status });
  } finally {
    await disableUatData(db, rec);
  }

  // ---- 6. Database rules, screen, routes and runbook ---------------------------------------------------------
  const cons = (await db.query(`SELECT conname FROM pg_constraint WHERE conrelid = 'bcp_register_exports'::regclass;`)).rows.map((r: any) => r.conname);
  const idx = (await db.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'bcp_register_exports';`)).rows.map((r: any) => r.indexname);
  check('87.26 the database itself refuses self-approval and keeps one waiting request per person',
    cons.includes('chk_bcp_register_maker_checker_distinct') && idx.includes('uq_bcp_register_exports_one_pending_per_maker'), { cons, idx });
  const shell = read('src/components/admin/AdminAppShell.tsx');
  const access = ADMIN_PAGE_ACCESS['/admin/business-continuity'];
  check('87.27 the staff menu offers the page to the roles its API admits',
    /href: '\/admin\/business-continuity'/.test(shell) && JSON.stringify([...(access?.roles || [])].sort()) === JSON.stringify(['ADMIN', 'AUDITOR', 'COMPLIANCE', 'OPERATIONS_CHECKER']));
  const dlRoute = read('src/app/api/v1/admin/bcp-register/exports/[id]/download/route.ts');
  const decRoute = read('src/app/api/v1/admin/bcp-register/exports/[id]/decision/route.ts');
  check('87.28 downloads are POST with the CSRF check; only the decision route returns a key; responses are not cached',
    /export async function POST/.test(dlRoute) && !/export async function GET/.test(dlRoute) && /requireCsrfForCookieMutation/.test(dlRoute) &&
    /key: out\.key/.test(decRoute) && !/\.key\b/.test(read('src/app/api/v1/admin/bcp-register/route.ts').replace(/keyFingerprint/g, '')) && /no-store/.test(dlRoute) && /no-store/.test(decRoute));
  const runbook = read('docs/operations/BUSINESS_CONTINUITY_REGISTER.md');
  check('87.29 the runbook covers paras 56 and 58, dual control, the blocked handover, opening a file and how often to drill',
    /para 56/.test(runbook) && /Para 58/.test(runbook) && /different\* person/.test(runbook) && /not available yet/.test(runbook) && /bcp-register-open\.ts/.test(runbook) && /at least monthly/.test(runbook));

  const { BcpRegisterService: Svc, BCP_DRILL_MAX_AGE_DAYS: MAX_AGE } = await import('../../src/lib/bcp/register-exports');
  const fresh = await Svc.freshness(db);
  const later = await Svc.freshness(db, new Date(Date.now() + (MAX_AGE + 2) * 86_400_000));
  const centre = read('src/app/api/v1/admin/compliance-centre/route.ts');
  check('87.32 the compliance centre shows where the data is stored and when the last register was produced, and flags a drill older than 35 days',
    fresh.schemaReady && !!fresh.lastApprovedAt && fresh.daysSince === 0 && !fresh.overdue && later.overdue &&
    /dataResidency: dataResidencyReport\(\)/.test(centre) && /BcpRegisterService\.freshness\(db\)/.test(centre) &&
    /OperationalControls/.test(read('src/app/admin/compliance/page.tsx')), { fresh, laterOverdue: later.overdue });
  const svc = read('src/lib/bcp/register-exports.ts');
  check('87.30 the register is built from one consistent snapshot (REPEATABLE READ), and a clash between two approvers is reported plainly',
    /SET TRANSACTION ISOLATION LEVEL REPEATABLE READ/.test(svc) && svc.indexOf('REPEATABLE READ') < svc.indexOf('buildServicingRegister(tx') &&
    /could not serialize access/.test(read('src/app/api/v1/admin/bcp-register/http.ts')));
  const migrate = read('scripts/ops/neon-migrate-with-backup.ts');
  check('87.31 running the migration tool again is a no-op that keeps the evidence of the run that applied it',
    /Nothing to do: \$\{expected\.join/.test(migrate) && migrate.indexOf('Nothing to do') < migrate.indexOf('differ from expected') &&
    /prior\?\.outcome === 'APPLIED_AND_VERIFIED'/.test(migrate) && /\.rerun-/.test(migrate) &&
    /Correction — `neon-migration-070-evidence\.json`/.test(read('docs/implementation/migrations/README.md')));

  console.log(`\n  Phase 87 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
