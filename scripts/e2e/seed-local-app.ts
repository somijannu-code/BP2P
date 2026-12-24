// =============================================================================
// Prepares a throwaway LOCAL database for browser tests and for looking at screens (Phase 96).
//   DATABASE_URL=postgres://…@127.0.0.1:…/<name> npx tsx scripts/e2e/seed-local-app.ts --out=<file outside the repo or .e2e/>
// Applies every migration, creates the sandbox test accounts (one shared password) and walks two synthetic
// loans through the real API routes: one paid out with EMIs, one open to lenders. Also a complaint and a loan
// request waiting for review. Synthetic data only.
// Refuses any database that is not on this machine: it must never touch the shared sandbox.
// =============================================================================

import fs from 'fs';
import path from 'path';

export const E2E_PASSWORD = 'Test12345678';

export function assertLocalDatabase(url: string | undefined): void {
  let host = '';
  try { host = new URL(String(url || '')).hostname; } catch { /* handled below */ }
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) {
    throw new Error('REFUSED: the browser-test database must be on this machine (localhost or 127.0.0.1).');
  }
}

const CONSENTS = {
  affirmativeBorrowerSelectionConsent: true, statutoryRiskDisclosureAcknowledged: true,
  singleBorrowerCapAcknowledged: true, aggregateExposureCapAcknowledged: true,
};

function must(step: string, r: { status: number; json: any }, ...ok: number[]) {
  if (!ok.includes(r.status)) throw new Error(`${step} failed (${r.status}): ${r.json?.error || r.json?.code || 'no message'}`);
  return r.json;
}

async function main() {
  const out = (process.argv.find((a) => a.startsWith('--out=')) || '').slice(6);
  if (!out) throw new Error('Pass --out=<file> for the account list.');
  assertLocalDatabase(process.env.DATABASE_URL);

  const { PostgresConnectionManager } = await import('../../src/db/client');
  const { MigrationRunner } = await import('../../src/db/migrate');
  const { seedSandboxTestAccounts, STAFF_ROLES, TEST_DOMAIN } = await import('../ops/seed-sandbox-test-accounts');
  const kit = await import('../uat/uat-kit');
  const { fundAgreementViaApi } = await import('../uat/funding-flow');
  const { POST: createCommitment } = await import('../../src/app/api/v1/lender/commitments/route');
  const { POST: confirmCommitment } = await import('../../src/app/api/v1/lender/commitments/[id]/confirm/route');
  const { POST: evaluateFormation } = await import('../../src/app/api/v1/operations/loan-formation/evaluations/route');
  const { POST: makerReview } = await import('../../src/app/api/v1/operations/loan-formation/evaluations/[id]/maker-review/route');
  const { POST: checkerDecision } = await import('../../src/app/api/v1/operations/loan-formation/evaluations/[id]/checker-decision/route');
  const { POST: createAgreement } = await import('../../src/app/api/v1/agreements/route');
  const { POST: publishAgreement } = await import('../../src/app/api/v1/agreements/[id]/publish/route');
  const { POST: acceptAgreement } = await import('../../src/app/api/v1/agreements/[id]/accept/route');
  const { GET: getKfs } = await import('../../src/app/api/v1/agreements/[id]/kfs/route');
  const { POST: agreementReadiness } = await import('../../src/app/api/v1/agreements/[id]/readiness/route');
  const { POST: requestDisbursement } = await import('../../src/app/api/v1/operations/disbursements/route');
  const { POST: approveDisbursement } = await import('../../src/app/api/v1/operations/disbursements/[id]/approve/route');
  const { POST: executeDisbursement } = await import('../../src/app/api/v1/operations/disbursements/[id]/execute/route');
  const { POST: complain } = await import('../../src/app/api/v1/compliance/grievances/route');

  const db: any = await PostgresConnectionManager.getClient();
  if (db.engineType !== 'standalone_postgresql') throw new Error('REFUSED: could not reach the local PostgreSQL server.');
  await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;').catch(() => undefined);
  await new MigrationRunner(db, path.join(process.cwd(), 'src/db/migrations')).migrate();
  const { loadSyntheticSanctionsLists } = await import('../uat/synthetic-sanctions');
  await loadSyntheticSanctionsLists(db); // This database is always on this machine (checked above).
  const accounts = await seedSandboxTestAccounts(db, { sharedPassword: E2E_PASSWORD });

  const actor = async (email: string) => {
    const u = (await db.query(`SELECT id, participant_id, role FROM auth_users WHERE email = $1;`, [email])).rows[0];
    const principal = String(u.participant_id ?? u.id);
    return { participantId: principal, authUserId: Number(u.id), token: await kit.issueSession(db, Number(u.id), principal, u.role) } as any;
  };
  const rec = new kit.UatRecorder(kit.newTag('e2e'));
  const maker = await actor(`operations.maker@${TEST_DOMAIN}`);
  const checker = await actor(`operations.checker@${TEST_DOMAIN}`);
  const borrower = await actor(`borrower@${TEST_DOMAIN}`);
  const lender = await actor(`lender@${TEST_DOMAIN}`);
  const second = await kit.onboardLenderViaApi(db, rec, 'LENDER_TWO', maker, checker);
  const lenders = [lender, second];

  // ---- Loan 1: funded by two lenders who each chose it, paid out, EMIs scheduled ----
  const { loanRequestId, listingId } = await kit.seedActiveListing(db, rec, borrower, '2000000');
  const commitmentIds: string[] = [];
  for (const [i, l] of lenders.entries()) {
    const d = must('commit', await kit.call(createCommitment, '/api/v1/lender/commitments', l.token, { listingId, amountPaise: '1000000', idempotencyKey: `${rec.tag}-d${i}` }), 201);
    const id = String(d.commitment.id);
    must('confirm', await kit.call(confirmCommitment, `/api/v1/lender/commitments/${id}/confirm`, l.token, { ...CONSENTS, idempotencyKey: `${rec.tag}-c${i}` }, { id }), 200);
    commitmentIds.push(id);
  }
  must('evaluate', await kit.call(evaluateFormation, '/api/v1/operations/loan-formation/evaluations', maker.token, { loanRequestId, marketplaceListingId: listingId }), 201);
  const ev = (await db.query(`SELECT id FROM loan_formation_readiness_evaluations WHERE marketplace_listing_id = $1 ORDER BY created_at DESC LIMIT 1;`, [listingId])).rows[0];
  const evId = String(ev.id);
  must('formation maker', await kit.call(makerReview, `/x/${evId}`, maker.token, { recommendation: 'RECOMMEND_FORMATION', notes: 'Browser-test data: fully funded, checks passed.' }, { id: evId }), 200);
  const hash = (await db.query('SELECT snapshot_hash FROM loan_formation_readiness_evaluations WHERE id = $1;', [evId])).rows[0].snapshot_hash;
  must('formation checker', await kit.call(checkerDecision, `/x/${evId}`, checker.token, { decision: 'APPROVED', notes: 'Browser-test data: approved by the checker.', expectedSnapshotHash: hash }, { id: evId }), 200);
  const agreementId = String(must('agreement', await kit.call(createAgreement, '/api/v1/agreements', maker.token, { readinessEvaluationId: evId }), 200, 201).agreement.id);
  must('publish', await kit.call(publishAgreement, `/x/${agreementId}`, checker.token, {}, { id: agreementId }), 200);
  const expectedContentHash = (await db.query(`SELECT content_hash FROM p2p_loan_agreement_versions WHERE agreement_id = $1 AND status = 'ACTIVE' ORDER BY version_number DESC LIMIT 1;`, [agreementId])).rows[0].content_hash;
  const kfsHash = must('kfs', await kit.call(getKfs, `/x/${agreementId}`, borrower.token, undefined, { id: agreementId }), 200).kfs.hash;
  must('borrower signs', await kit.call(acceptAgreement, `/x/${agreementId}`, borrower.token, { expectedContentHash, kfsHash }, { id: agreementId }), 200);
  for (const [i, l] of lenders.entries()) must('lender signs', await kit.call(acceptAgreement, `/x/${agreementId}`, l.token, { expectedContentHash, commitmentId: commitmentIds[i] }, { id: agreementId }), 200);
  must('readiness', await kit.call(agreementReadiness, `/x/${agreementId}`, maker.token, {}, { id: agreementId }), 200);
  await fundAgreementViaApi({ db, rec, borrower, lenders, maker, checker, agreementId, commitmentIds });
  const dis = must('disbursement', await kit.call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `${rec.tag}-dis`, notes: 'Browser-test data: all parties signed.' }), 201);
  const disId = String(dis.disbursement.id);
  must('approve payout', await kit.call(approveDisbursement, `/x/${disId}`, checker.token, { notes: 'Browser-test data: bank and readiness checked.' }, { id: disId }), 200);
  must('pay out', await kit.call(executeDisbursement, `/x/${disId}`, checker.token, {}, { id: disId }), 200);

  // ---- Loan 2: open to lenders. A loan request waiting for review. A complaint. ----
  const other = await kit.onboardBorrowerViaApi(db, rec, 'BORROWER_TWO', maker, checker);
  const open = await kit.seedActiveListing(db, rec, other, '5000000');
  const waiting = (await db.query(
    `INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
     VALUES ($1, $2, $3, 3000000, 12, 'Home repair', 'SUBMITTED', TRUE) RETURNING id;`,
    [`BLR-${rec.tag.toUpperCase()}-W`, other.authUserId, other.participantId])).rows[0];
  must('complaint', await kit.call(complain, '/api/v1/compliance/grievances', borrower.token, { subject: 'EMI date question', description: 'Synthetic complaint: please explain how my first EMI date was chosen.', category: 'OTHER' }), 200, 201);

  const failed = rec.steps.filter((s) => s.status === 'FAIL');
  if (failed.length) throw new Error(`Loan journey steps failed: ${failed.map((f) => f.name).join(', ')}`);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({
    password: E2E_PASSWORD,
    staff: Object.fromEntries(STAFF_ROLES.map((r) => { const a = accounts.find((x) => x.role === r)!; return [r, { email: a.email, totpSecret: a.mfaSecret }]; })),
    customers: Object.fromEntries(['borrower', 'lender', 'borrower.new', 'lender.new'].map((k) => [k, { email: `${k}@${TEST_DOMAIN}` }])),
    ids: { agreementId, fundedListingId: listingId, fundedLoanRequestId: loanRequestId, openListingId: open.listingId, waitingLoanRequestId: String(waiting.id), borrowerId: borrower.participantId, lenderId: lender.participantId, secondLenderId: second.participantId, secondBorrowerId: other.participantId },
  }, null, 2), { mode: 0o600 });
  console.log(`Ready. Accounts and ids written to ${out}`);
}

if (process.argv[1]?.endsWith('seed-local-app.ts')) {
  main().then(() => process.exit(0)).catch((e) => { console.error(String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<database>')); process.exit(1); });
}
