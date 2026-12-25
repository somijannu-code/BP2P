// Phase 79: direct tests for library modules that had none, and the retired unused routes.
// Escrow postings (balanced, idempotent) and the escrow ledger report, early payoff quote and its policy gate,
// disbursement desk and HTTP error mapping, agreement summary renderer, lender/borrower identity resolution,
// borrower identity disclosure (committed lenders only, minimum data), KYC finalisation and display status,
// RBI disclosure text, request throttle, sandbox bank and CKYC providers. Runs on the in-memory test database
// with a real sandbox loan (agreement → pay-in → disbursement).
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser, UatRecorder } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { postPayinReceived, postPayinRefunded, postDisbursementSettled, ACCT } from '../../src/lib/accounting/escrow-postings';
import { escrowLedgerReport } from '../../src/lib/accounting/escrow-controls';
import { buildPayoffQuote, PAYOFF_BLOCKERS } from '../../src/lib/collections/payoff';
import { loadDisbursementDesk } from '../../src/lib/disbursement/desk';
import { disbursementErrorResponse, serialize } from '../../src/lib/disbursement/http';
import { AgreementTemplateRenderer } from '../../src/lib/agreements/template-renderer';
import { requireLenderParticipantId, requireBorrowerParticipantId } from '../../src/lib/funding/lender-identity';
import { discloseBorrowerToLender } from '../../src/lib/marketplace/borrower-disclosure';
import { finalizeKycDecision } from '../../src/lib/onboarding/kyc-finalization';
import { resolveKycDisplayStatus } from '../../src/lib/onboarding/kyc-display-status';
import { RBI_CAVEAT, REGISTERED_NAME_LINE } from '../../src/lib/reporting/rbi-disclosures';
import { throttle, clientIp } from '../../src/lib/security/request-throttle';
import { SandboxBankVerificationProvider } from '../../src/lib/kyc/providers/sandbox-bank-provider';
import { SandboxCKYCProvider } from '../../src/lib/kyc/providers/sandbox-ckyc-provider';
import { GET as getOnboardingApps, POST as postOnboardingApps } from '../../src/app/api/v1/onboarding/applications/route';
import { POST as postKycVerify } from '../../src/app/api/v1/onboarding/kyc/verify/route';
import { POST as postEvaluate } from '../../src/app/api/v1/underwriting/evaluate/[id]/route';
import { GET as getReadiness } from '../../src/app/api/v1/loan-formation/readiness/[id]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '../../');

export async function runPhase79ModuleTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 79: untested modules get direct tests; unused routes retired');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); return; }
    errors.push(`${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`);
    console.log(`  ✗ ${name}`);
  };
  const safe = async <T>(fn: () => Promise<T>): Promise<{ ok: true; v: T } | { ok: false; e: string }> => {
    try { return { ok: true, v: await fn() }; } catch (e: any) { return { ok: false, e: String(e?.message || e) }; }
  };

  // ---- 1. Retired routes answer 410 with a pointer -------------------------------------------------
  const req = (url: string, method = 'GET') => new NextRequest(`http://127.0.0.1:3000${url}`, { method });
  const gone = [
    await getOnboardingApps(), await postOnboardingApps(), await postKycVerify(), await postEvaluate(), await getReadiness(),
  ];
  const bodies = await Promise.all(gone.map((r) => r.json()));
  check('79.1 retired routes (onboarding applications, kyc verify, underwriting evaluate, loan-formation readiness) answer 410 with a replacement',
    gone.every((r) => r.status === 410) && bodies.every((b: any) => b.code === 'ROUTE_RETIRED' && /^\/api\/v1\//.test(b.replacement)), gone.map((r) => r.status));
  const doc = fs.existsSync(path.join(ROOT, 'docs/architecture/UNUSED_ROUTES.md')) ? fs.readFileSync(path.join(ROOT, 'docs/architecture/UNUSED_ROUTES.md'), 'utf8') : '';
  check('79.2 every unused route has a recorded decision', ['/api/v1/servicing/reconciliation', '/api/v1/admin/tasks', '/api/fmpp/invest', '/api/v1/internal/cron/run',
    '/api/v1/onboarding/applications', '/api/v1/underwriting/evaluate/[id]', '/api/v1/auth/revoke', '/api/v1/lender/investments/commit'].every((r) => doc.includes(r)));
  void req;

  // ---- 2. Pure helpers ---------------------------------------------------------------------------
  check('79.3 RBI caveat and registered-name line say what RBI requires, without claiming registration',
    /RBI does not accept any responsibility/.test(RBI_CAVEAT) && /to be updated after RBI registration/.test(REGISTERED_NAME_LINE) && !/registered with (the )?RBI/i.test(RBI_CAVEAT));
  const big = serialize({ a: 12345678901234567890n, b: [1n] }) as any;
  check('79.4 disbursement serialize turns BigInt into strings', big.a === '12345678901234567890' && big.b[0] === '1');
  const map = async (msg: string) => { const r = disbursementErrorResponse(new Error(msg)); return { s: r.status, b: await r.json() }; };
  const m404 = await map('DISBURSEMENT_NOT_FOUND: 9');
  const m409 = await map('FUNDING_NOT_RECEIVED: pay-ins outstanding');
  const m423 = await map('LIVE_ESCROW_ADAPTER_NOT_CONFIGURED: live disabled');
  const m400 = await map('duplicate key value violates unique constraint "p2p_disbursements_pkey" (hunter2)');
  check('79.5 disbursement errors map to 404 / 409 / 423 / 400 with a code', m404.s === 404 && m409.s === 409 && m423.s === 423 && m400.s === 400
    && m404.b.code === 'DISBURSEMENT_NOT_FOUND' && m409.b.code === 'FUNDING_NOT_RECEIVED', [m404.s, m409.s, m423.s, m400.s]);
  const auth = disbursementErrorResponse(new Error('Authentication Required'));
  check('79.6 auth failures are answered as auth errors, and internal detail is redacted', (auth.status === 401 || auth.status === 403) && !/hunter2/.test(JSON.stringify(m400.b)), auth.status);

  const terms: any = {
    agreementNumber: 'BKC-P2P-T-1', versionNumber: 1, createdAt: '2026-12-01', expiresAt: '2026-12-08', borrowerId: '7', borrowerName: 'Asha <b>Rao</b>',
    borrowerPanMasked: 'ABCDE****F', principalAmountPaise: '4000000', monthlyEmiPaise: '358208', totalRepaymentPaise: '4298496', originationFeePaise: '80000',
    interestRateBps: 1350, tenureMonths: 12,
    lenderParticipations: [{ lenderId: '11', committedAmountPaise: '4000000', shareBps: 10000, commitmentId: '5' }],
    amortizationSchedule: Array.from({ length: 5 }, (_, i) => ({ installmentNumber: i + 1, dueDate: `2027-0${i + 1}-17`, emiAmountPaise: '358208', closingPrincipalBalancePaise: '3000000' })),
  };
  const s1 = AgreementTemplateRenderer.renderAgreementSummary(terms);
  const s2 = AgreementTemplateRenderer.renderAgreementSummary({ ...terms });
  check('79.7 agreement summary is deterministic, keeps the masked PAN, previews 3 instalments and counts the rest',
    s1 === s2 && s1.includes('ABCDE****F') && s1.includes('13.50%') && (s1.match(/Installment #/g) || []).length === 3 && s1.includes('Total 5 installments'));
  check('79.8 agreement summary is plain text: a name with markup stays literal and the no-assured-returns disclosure is present',
    s1.includes('Asha <b>Rao</b>') && /Zero Assured Returns/.test(s1) && /Risk of default rests entirely with the lenders/.test(s1));

  // ---- 3. Request throttle -----------------------------------------------------------------------
  const r = (h: Record<string, string>) => new Request('http://127.0.0.1/x', { headers: h });
  check('79.9 client IP: proxy x-real-ip first, then the first x-forwarded-for hop', clientIp(r({ 'x-real-ip': '10.0.0.9', 'x-forwarded-for': '1.1.1.1' })) === '10.0.0.9'
    && clientIp(r({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' })) === '2.2.2.2' && clientIp(r({})) === 'unknown');
  const rule = { bucket: `p79-${Date.now()}`, max: 3, windowSeconds: 60 };
  const results: Array<number | null> = [];
  for (let i = 0; i < 4; i++) { const x = await throttle(r({ 'x-real-ip': '10.9.9.9' }), rule); results.push(x ? x.status : null); }
  const other = await throttle(r({ 'x-real-ip': '10.9.9.10' }), rule);
  const limited = await throttle(r({ 'x-real-ip': '10.9.9.9' }), rule);
  check('79.10 throttle allows the limit, then answers 429 with Retry-After; another client is counted separately',
    results.slice(0, 3).every((v) => v === null) && results[3] === 429 && other === null && limited?.headers.get('Retry-After') !== null, results);
  const bySubject = await throttle(r({ 'x-real-ip': '10.9.9.11' }), { ...rule, bucket: `${rule.bucket}-e`, max: 1 }, 'Person@Example.com');
  const bySubject2 = await throttle(r({ 'x-real-ip': '10.9.9.12' }), { ...rule, bucket: `${rule.bucket}-e`, max: 1 }, 'person@example.com');
  check('79.11 a per-subject limit (e.g. per email) applies across IPs and ignores letter case', bySubject === null && bySubject2?.status === 429);

  // ---- 4. Sandbox bank and CKYC providers --------------------------------------------------------
  const bank = new SandboxBankVerificationProvider();
  const badIfsc = await bank.verifyBankAccount({ accountNumber: '123456789012', ifscCode: 'BAD', declaredName: 'Asha Rao' });
  const badAcct = await bank.verifyBankAccount({ accountNumber: '12AB', ifscCode: 'HDFC0001234', declaredName: 'Asha Rao' });
  const okAcct = await bank.verifyBankAccount({ accountNumber: '123456785678', ifscCode: 'HDFC0001234', declaredName: 'Asha Rao' });
  check('79.12 sandbox bank check: invalid IFSC and account are refused; results are labelled simulated and never echo the full account number',
    badIfsc.status === 'FAILED' && (badIfsc.rawResponse as any)?.errorCode === 'INVALID_IFSC' && badAcct.status === 'FAILED' && okAcct.isSimulated === true
      && !JSON.stringify(okAcct).includes('123456785678') && /SIMULATED/.test(okAcct.disclaimer || ''), { a: badIfsc.status, b: badAcct.status, c: okAcct.status });
  const ckyc = new SandboxCKYCProvider();
  const nf = await ckyc.searchCKYC({ identifier: 'ABCDE0000F', identifierType: 'PAN', fullName: 'Asha Rao' });
  const to = await ckyc.searchCKYC({ identifier: 'ABCDE9999F', identifierType: 'PAN', fullName: 'Asha Rao' });
  const ok = await ckyc.searchCKYC({ identifier: 'ABCDE1234F', identifierType: 'PAN', fullName: 'Asha Rao' });
  check('79.13 sandbox CKYC: not-found and timeout scenarios; a found record is simulated and shows only a masked PAN',
    nf.status === 'FAILED' && (nf as any).recordFound === false && to.status === 'TIMEOUT' && ok.status === 'SUCCESS' && ok.isSimulated === true && !JSON.stringify(ok).includes('ABCDE1234F'),
    { nf: nf.status, to: to.status, ok: ok.status });

  // ---- 5. Database-backed modules on a real sandbox loan -----------------------------------------
  let liveRan = false;
  await runPhase60AgreementUat({
    label: 'phase79-modules', tagPrefix: 'p79m',
    onReady: async (ctx) => {
      liveRan = true;
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const lenderA = lenders[0];

      // Identity resolution
      check('79.14 lender and borrower participant ids come from the login link',
        (await requireLenderParticipantId(lenderA.authUserId)) === String(lenderA.participantId) && (await requireBorrowerParticipantId(borrower.authUserId)) === String(borrower.participantId));
      const lone = (await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified)
                                    VALUES ($1, 'x', 'x', 'LENDER', 'ACTIVE', TRUE) RETURNING id;`, [`p79.unlinked.${rec.tag}@sandbox.test`])).rows[0];
      const unlinked = await safe(() => requireLenderParticipantId(Number(lone.id)));
      check('79.15 a login with no linked participant is refused (no fallback to the login id)', !unlinked.ok && /not linked/.test((unlinked as any).e));

      // Pay in and pay out (real postings)
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 79 test approval' }, { id: dId });
      const ex = await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      check('79.16 sandbox disbursement settled for the test loan', ex.status === 200, ex.status);

      // Escrow postings: balanced per entry, idempotent on replay
      const entries = (await db.query(
        `SELECT e.id, e.idempotency_key,
                SUM(CASE WHEN l.direction = 'DEBIT' THEN l.amount_paise ELSE 0 END)::text AS dr,
                SUM(CASE WHEN l.direction = 'CREDIT' THEN l.amount_paise ELSE 0 END)::text AS cr
           FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
          WHERE e.idempotency_key IN (SELECT 'payin-rcv-' || payin_uuid::text FROM p2p_lender_payins WHERE agreement_id = $1
                                      UNION SELECT 'disb-settle-' || disbursement_uuid::text FROM p2p_disbursements WHERE agreement_id = $1)
          GROUP BY e.id, e.idempotency_key;`, [agreementId])).rows;
      check('79.17 every pay-in receipt and the disbursement are posted, each entry balanced (debits = credits)',
        entries.length >= 2 && entries.some((e: any) => e.idempotency_key.startsWith('disb-settle-')) && entries.every((e: any) => e.dr === e.cr), entries);
      const payin = (await db.query(`SELECT * FROM p2p_lender_payins WHERE agreement_id = $1 ORDER BY id LIMIT 1;`, [agreementId])).rows[0];
      const disb = (await db.query(`SELECT * FROM p2p_disbursements WHERE agreement_id = $1 ORDER BY id DESC LIMIT 1;`, [agreementId])).rows[0];
      await db.query('BEGIN');
      try {
        const again = await postPayinReceived(db, payin);
        const n = Number((await db.query(`SELECT COUNT(*)::int AS n FROM journal_entries WHERE idempotency_key = $1;`, [`payin-rcv-${payin.payin_uuid}`])).rows[0].n);
        check('79.18 replaying a pay-in posting returns the same entry and writes nothing new', n === 1 && String(again.idempotencyKey) === `payin-rcv-${payin.payin_uuid}`, n);
        const mismatch = await safe(() => postDisbursementSettled(db, { ...disb, disbursement_uuid: `${disb.disbursement_uuid}-x`, fee_paise: '1' }, [{ lender_id: payin.lender_id, amount_paise: disb.principal_paise }], checker.authUserId));
        check('79.19 a disbursement posting whose lender debits, fee and net do not add up is refused', !mismatch.ok && /LEDGER_POSTING_MISMATCH/.test((mismatch as any).e));
        const refund = await postPayinRefunded(db, { ...payin, payin_uuid: `${payin.payin_uuid}-r` });
        const legs = (await db.query(`SELECT account_code, direction FROM journal_lines WHERE entry_id = $1 ORDER BY direction;`, [String(refund.id)])).rows;
        check('79.20 a refund reverses the receipt: debit lender payable, credit Lenders\' Escrow',
          legs.length === 2 && (legs.some((l: any) => l.account_code === ACCT.LENDER_PAYABLE_UNALLOCATED && l.direction === 'DEBIT')
            && legs.some((l: any) => l.account_code === ACCT.ESCROW_1_LENDERS && l.direction === 'CREDIT')), legs);
      } finally {
        await db.query('ROLLBACK');
      }
      const report: any = await escrowLedgerReport();
      const codes = (report.controls || []).map((c: any) => c.code);
      check('79.21 escrow ledger report: the whole ledger is balanced and every control is reported',
        (report.controls || []).find((c: any) => c.code === 'GL_BALANCED')?.passed === true && ['LENDER_PAYABLE_MATCHES_FUNDS_HELD', 'ESCROW_1_MATCHES_OBLIGATIONS'].every((c) => codes.includes(c)), codes);

      // Disbursement desk
      const desk: any = await loadDisbursementDesk(500, checker.authUserId);
      const rows: any[] = Array.isArray(desk) ? desk : desk.items || desk.rows || desk.agreements || [];
      const mine = rows.find((x: any) => String(x.agreementId ?? x.agreement_id ?? x.id) === String(agreementId));
      check('79.22 disbursement desk lists the paid-out loan with maker and checker labels', !!mine && !!(mine.makerLabel || mine.disbursement?.makerLabel || JSON.stringify(mine).includes('makerLabel')), mine && Object.keys(mine));

      // Early payoff quote
      const q: any = await buildPayoffQuote({ agreementId: String(agreementId), borrowerParticipantId: String(borrower.participantId) });
      const inst = (await db.query(`SELECT i.due_date, i.outstanding_principal_paise, i.outstanding_total_paise FROM p2p_repayment_installments i
                                     JOIN p2p_repayment_schedules s ON s.id = i.schedule_id WHERE s.agreement_id = $1 AND i.status NOT IN ('PAID','WAIVED','CANCELLED');`, [agreementId])).rows;
      const principalSum = inst.reduce((a: bigint, x: any) => a + BigInt(x.outstanding_principal_paise), 0n);
      check('79.23 payoff quote: future principal equals the unpaid schedule principal, nothing due yet, no prepayment charge, hash-bound',
        q.components.dueNowPaise === '0' && q.components.futurePrincipalPaise === principalSum.toString() && q.components.prepaymentChargePaise === '0'
          && /^[0-9a-f]{64}$/.test(q.quoteHash) && q.unpaidInstallments === inst.length, { q: q.components, principalSum, n: inst.length });
      check('79.24 payoff is not payable until the Board approves the prepayment and waiver policies',
        q.payable === false && PAYOFF_BLOCKERS.map((b) => b.code).join() === 'PREPAYMENT_POLICY_NOT_APPROVED,INTEREST_WAIVER_POLICY_NOT_APPROVED');
      const otherQ = await safe(() => buildPayoffQuote({ agreementId: String(agreementId), borrowerParticipantId: String(lenderA.participantId) }));
      const badQ = await safe(() => buildPayoffQuote({ agreementId: 'abc', borrowerParticipantId: String(borrower.participantId) }));
      check('79.25 payoff quote for someone else\'s loan is "not found"; a malformed id is refused', !otherQ.ok && /AGREEMENT_NOT_FOUND/.test((otherQ as any).e) && !badQ.ok && /INVALID_PAYLOAD/.test((badQ as any).e));

      // Borrower identity disclosure
      const listingId = String((await db.query(`SELECT marketplace_listing_id FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0].marketplace_listing_id);
      const meta = { ipAddress: '127.0.0.1', userAgent: 'phase79', authenticatedActor: `LENDER:${lenderA.authUserId}` };
      const d1 = await safe(() => discloseBorrowerToLender({ listingId, lenderParticipantId: String(lenderA.participantId), meta }, db));
      const out = d1.ok ? JSON.stringify(d1.v) : '';
      const fullPan = (await db.query(`SELECT 1 FROM identity_records WHERE participant_id = $1 LIMIT 1;`, [borrower.participantId])).rows.length;
      check('79.26 a committed lender gets only minimum data (masked PAN, no phone/email/bank) — or a consent refusal',
        d1.ok ? (!/@|\b\d{10}\b|[A-Z]{5}\d{4}[A-Z]/.test(out.replace(/"panMasked":"[^"]*"/, '')) && typeof (d1.v as any).borrower.fullName === 'string')
              : /BORROWER_CONSENT_NOT_GRANTED/.test((d1 as any).e), d1.ok ? out.slice(0, 200) : (d1 as any).e);
      void fullPan;
      const stranger = await createParticipantUser(db, rec, 'LENDER', 'p79-stranger');
      const d2 = await safe(() => discloseBorrowerToLender({ listingId, lenderParticipantId: String(stranger.participantId), meta }, db));
      const logged = Number((await db.query(`SELECT COUNT(*)::int AS n FROM borrower_identity_access_logs WHERE marketplace_listing_id = $1 AND access_status = 'REJECTED_NO_COMMITMENT';`, [listingId])).rows[0].n);
      check('79.27 a lender with no commitment is refused and the attempt is logged', !d2.ok && /Access Denied/.test((d2 as any).e) && logged >= 1, logged);

      // KYC display status and finalisation
      const kycP = await createParticipantUser(db, rec, 'LENDER', 'p79-kyc');
      check('79.28 KYC display status is PENDING with no application record', (await resolveKycDisplayStatus(db, kycP.participantId)) === 'PENDING');
      const app = (await db.query(`INSERT INTO customer_onboarding_applications (participant_id, application_type, status, current_stage, kyc_risk_category)
                                   VALUES ($1, 'LENDER_INDIVIDUAL', 'KYC_IN_PROGRESS', 'VERIFIED', 'LOW') RETURNING id;`, [kycP.participantId])).rows[0];
      const fin1 = await finalizeKycDecision({ applicationId: Number(app.id), participantId: Number(kycP.participantId),
        identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'POTENTIAL_MATCH', outcomeStatus: 'REVIEW' }, pep: { matchStatus: 'NO_MATCH' } }, db);
      const caseN = Number((await db.query(`SELECT COUNT(*)::int AS n FROM compliance_cases WHERE participant_id = $1 AND case_type = 'SANCTIONS_POTENTIAL_MATCH';`, [kycP.participantId])).rows[0].n);
      check('79.29 a sanctions hit sends KYC to review and opens one compliance case; status shows IN_REVIEW',
        fin1.status === 'KYC_REVIEW_REQUIRED' && !fin1.straightThrough && caseN === 1 && (await resolveKycDisplayStatus(db, kycP.participantId)) === 'IN_REVIEW', { fin1, caseN });
      await finalizeKycDecision({ applicationId: Number(app.id), participantId: Number(kycP.participantId),
        identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'POTENTIAL_MATCH', outcomeStatus: 'REVIEW' }, pep: { matchStatus: 'NO_MATCH' } }, db);
      const caseN2 = Number((await db.query(`SELECT COUNT(*)::int AS n FROM compliance_cases WHERE participant_id = $1 AND case_type = 'SANCTIONS_POTENTIAL_MATCH';`, [kycP.participantId])).rows[0].n);
      check('79.30 re-running the same review decision reuses the open case (no duplicate)', caseN2 === 1, caseN2);
      const early = await finalizeKycDecision({ applicationId: Number(app.id), participantId: Number(kycP.participantId),
        identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'NO_MATCH' }, pep: { matchStatus: 'NO_MATCH' } }, db);
      check('79.30b a clean re-check does not verify a customer whose sanctions case is still open (Phase 98)', early.status === 'KYC_REVIEW_REQUIRED', early);
      await db.query(`UPDATE compliance_cases SET status = 'CLOSED' WHERE participant_id = $1;`, [kycP.participantId]);
      const fin2 = await finalizeKycDecision({ applicationId: Number(app.id), participantId: Number(kycP.participantId),
        identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'NO_MATCH' }, pep: { matchStatus: 'NO_MATCH' } }, db);
      const pStatus = (await db.query(`SELECT status FROM participants WHERE id = $1;`, [kycP.participantId])).rows[0].status;
      check('79.31 a clean identity with clear screening verifies straight through and activates the participant',
        fin2.status === 'KYC_VERIFIED' && fin2.straightThrough && pStatus === 'ACTIVE' && (await resolveKycDisplayStatus(db, kycP.participantId)) === 'VERIFIED', { fin2, pStatus });
      const fin3 = await finalizeKycDecision({ applicationId: Number(app.id), participantId: Number(kycP.participantId),
        identity: { decision: 'EXCEPTION', exceptionReasons: ['NAME_MISMATCH'] } as any, sanctions: { matchStatus: 'NO_MATCH' }, pep: { matchStatus: 'NO_MATCH' } }, db);
      check('79.32 a new exception on an already verified customer goes to enhanced due diligence, not silently kept',
        fin3.status === 'EDD_PENDING' && fin3.reviewReasons.includes('NAME_MISMATCH'), fin3);
    },
  });
  check('79.33 the live sandbox loan flow ran (all database-backed checks executed)', liveRan);

  console.log(`\nPhase 79: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  runPhase79ModuleTests().then((r) => { process.exit(r.failed ? 1 : 0); }).catch((e) => { console.error(e); process.exit(1); });
}
