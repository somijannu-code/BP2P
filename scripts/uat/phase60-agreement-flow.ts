// =============================================================================
// Phase 60: Fully funded listing → loan formation (maker → checker) → loan agreement
// (draft → publish → borrower + every lender accept with content hash) → pre-disbursement
// readiness. Sandbox only: disbursement stays locked (LIVE_DISBURSEMENT_ENABLED=false).
// Borrower and lenders go through the real onboarding APIs; staff use real sessions.
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { POST as createCommitment } from '../../src/app/api/v1/lender/commitments/route';
import { POST as confirmCommitment } from '../../src/app/api/v1/lender/commitments/[id]/confirm/route';
import { POST as evaluateFormation } from '../../src/app/api/v1/operations/loan-formation/evaluations/route';
import { POST as formationMakerReview } from '../../src/app/api/v1/operations/loan-formation/evaluations/[id]/maker-review/route';
import { POST as formationCheckerDecision } from '../../src/app/api/v1/operations/loan-formation/evaluations/[id]/checker-decision/route';
import { POST as createAgreement } from '../../src/app/api/v1/agreements/route';
import { POST as publishAgreement } from '../../src/app/api/v1/agreements/[id]/publish/route';
import { POST as acceptAgreement } from '../../src/app/api/v1/agreements/[id]/accept/route';
import { GET as getKfs } from '../../src/app/api/v1/agreements/[id]/kfs/route';
import { POST as rejectAgreement } from '../../src/app/api/v1/agreements/[id]/reject/route';
import { POST as agreementReadiness } from '../../src/app/api/v1/agreements/[id]/readiness/route';
import {
  UatRecorder, Actor, call, createStaff, newTag, onboardBorrowerViaApi, onboardLenderViaApi, seedActiveListing, disableUatData,
} from './uat-kit';

export interface Phase60Result {
  tag: string;
  outcome: 'PASS' | 'FAIL';
  steps: UatRecorder['steps'];
  cleanup: Record<string, unknown>;
}

const CONSENTS = {
  affirmativeBorrowerSelectionConsent: true,
  statutoryRiskDisclosureAcknowledged: true,
  singleBorrowerCapAcknowledged: true,
  aggregateExposureCapAcknowledged: true,
};

export interface ReadyAgreementContext {
  db: any;
  rec: UatRecorder;
  borrower: Actor;
  lenders: Actor[];
  maker: Actor;
  checker: Actor;
  agreementId: string;
  commitmentIds: string[];
}

export async function runPhase60AgreementUat(options: {
  label?: string;
  lenderRejects?: boolean;
  tagPrefix?: string;
  /** Runs once the agreement is PRE_DISBURSEMENT_READY, before cleanup (used by later phases). */
  onReady?: (ctx: ReadyAgreementContext) => Promise<void>;
} = {}): Promise<Phase60Result> {
  const db = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag(options.tagPrefix || 'p60'));
  try {
    if ((process.env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase() !== 'sandbox') throw new Error('UAT refuses to run outside sandbox');
    rec.step('SANDBOX_GUARD', true, { label: options.label || 'phase60', disbursementLive: process.env.LIVE_DISBURSEMENT_ENABLED === 'true' });

    // ---- 1. People -----------------------------------------------------------------------------------
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const borrower = await onboardBorrowerViaApi(db, rec, 'BORROWER', maker, checker);
    const lenders: Actor[] = [];
    for (const label of ['LENDER_A', 'LENDER_B']) lenders.push(await onboardLenderViaApi(db, rec, label, maker, checker));

    // ---- 2. Listing fully funded by two manual (Model A) commitments ---------------------------------------
    const { loanRequestId, listingId } = await seedActiveListing(db, rec, borrower, '2000000'); // ₹20,000
    const commitmentIds: string[] = [];
    for (const [i, lender] of lenders.entries()) {
      const d = await call(createCommitment, '/api/v1/lender/commitments', lender.token, { listingId, amountPaise: '1000000', idempotencyKey: `uat-${rec.tag}-d${i}` });
      const id = String(d.json?.commitment?.id ?? '');
      const c = id ? await call(confirmCommitment, `/api/v1/lender/commitments/${id}/confirm`, lender.token, { ...CONSENTS, idempotencyKey: `uat-${rec.tag}-c${i}` }, { id }) : { status: 0, json: null };
      rec.step(`LENDER_${'AB'[i]}_COMMITTED_10K`, d.status === 201 && c.status === 200, { draft: d.status, confirm: c.status, error: d.json?.error || c.json?.error });
      if (id) commitmentIds.push(id);
    }

    // ---- 3. Loan formation readiness: evaluate → maker recommend → independent checker approve ----------------
    const ev = await call(evaluateFormation, '/api/v1/operations/loan-formation/evaluations', maker.token, { loanRequestId, marketplaceListingId: listingId });
    const evRow = (await db.query(
      `SELECT id, readiness_status, is_formation_ready, snapshot_hash, blockers FROM loan_formation_readiness_evaluations
       WHERE marketplace_listing_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [listingId]
    )).rows[0];
    // All gates green → EVALUATING (awaiting dual control); FORMATION_READY only after the checker approves.
    rec.step('FORMATION_EVALUATED_ALL_GATES_GREEN', ev.status === 201 && evRow?.readiness_status === 'EVALUATING' && (evRow?.blockers || []).length === 0, {
      status: ev.status, readinessStatus: evRow?.readiness_status, blockers: evRow?.blockers, error: ev.json?.error,
    });
    if (!evRow) throw new Error('No formation evaluation recorded');
    const evId = String(evRow.id);

    const mr = await call(formationMakerReview, `/api/v1/operations/loan-formation/evaluations/${evId}/maker-review`, maker.token, {
      recommendation: 'RECOMMEND_FORMATION', notes: `UAT ${rec.tag}: fully funded, all gates green.`,
    }, { id: evId });
    rec.step('FORMATION_MAKER_RECOMMENDED', mr.status === 200, { status: mr.status, error: mr.json?.error });

    const hash = (await db.query('SELECT snapshot_hash FROM loan_formation_readiness_evaluations WHERE id = $1;', [evId])).rows[0]?.snapshot_hash;
    const selfDec = await call(formationCheckerDecision, `/api/v1/operations/loan-formation/evaluations/${evId}/checker-decision`, maker.token, {
      decision: 'APPROVED', notes: 'self-approval attempt', expectedSnapshotHash: hash,
    }, { id: evId });
    rec.step('FORMATION_MAKER_SELF_APPROVAL_REFUSED', selfDec.status === 403, { status: selfDec.status, code: selfDec.json?.code });
    const drift = await call(formationCheckerDecision, `/api/v1/operations/loan-formation/evaluations/${evId}/checker-decision`, checker.token, {
      decision: 'APPROVED', notes: 'stale hash attempt', expectedSnapshotHash: '0'.repeat(64),
    }, { id: evId });
    rec.step('FORMATION_STALE_SNAPSHOT_REFUSED', drift.status >= 400, { status: drift.status, code: drift.json?.code });
    const cd = await call(formationCheckerDecision, `/api/v1/operations/loan-formation/evaluations/${evId}/checker-decision`, checker.token, {
      decision: 'APPROVED', notes: `UAT ${rec.tag}: independent checker approves formation.`, expectedSnapshotHash: hash,
    }, { id: evId });
    const approved = (await db.query('SELECT readiness_status, is_formation_ready FROM loan_formation_readiness_evaluations WHERE id = $1;', [evId])).rows[0];
    rec.step('FORMATION_CHECKER_APPROVED', cd.status === 200 && approved?.readiness_status === 'FORMATION_READY' && approved?.is_formation_ready === true, { status: cd.status, ...approved, error: cd.json?.error });
    const again = await call(formationCheckerDecision, `/api/v1/operations/loan-formation/evaluations/${evId}/checker-decision`, checker.token, {
      decision: 'REJECTED', notes: 'attempt to overwrite a final decision', expectedSnapshotHash: hash,
    }, { id: evId });
    rec.step('FORMATION_DECISION_NOT_OVERWRITABLE', again.status === 409, { status: again.status, code: again.json?.code });

    // ---- 4. Loan agreement: draft → publish → acceptances (hash-bound) ------------------------------------------
    const ag = await call(createAgreement, '/api/v1/agreements', maker.token, { readinessEvaluationId: evId });
    const agreementId = String(ag.json?.agreement?.id ?? '');
    rec.step('AGREEMENT_DRAFTED', (ag.status === 200 || ag.status === 201) && agreementId !== '', { status: ag.status, agreementStatus: ag.json?.agreement?.status, error: ag.json?.error });
    if (!agreementId) throw new Error(`Agreement draft failed: ${ag.json?.error || ag.status}`);

    // Phase 70: publishing needs PUBLISH_AGREEMENT (checker-level); the maker who drafted it cannot publish.
    const makerPub = await call(publishAgreement, `/api/v1/agreements/${agreementId}/publish`, maker.token, {}, { id: agreementId });
    rec.step('AGREEMENT_PUBLISH_BY_MAKER_REFUSED', makerPub.status === 403, { status: makerPub.status });
    const pub = await call(publishAgreement, `/api/v1/agreements/${agreementId}/publish`, checker.token, {}, { id: agreementId });
    rec.step('AGREEMENT_PUBLISHED', pub.status === 200, { status: pub.status, error: pub.json?.error });

    const contentHash = (await db.query(
      `SELECT content_hash FROM p2p_loan_agreement_versions WHERE agreement_id = $1 AND status = 'ACTIVE' ORDER BY version_number DESC LIMIT 1;`,
      [agreementId]
    )).rows[0]?.content_hash;

    // Phase 73: the borrower reads the Key Fact Statement first; signing without it is refused.
    const kfsRes = await call(getKfs, `/api/v1/agreements/${agreementId}/kfs`, borrower.token, undefined, { id: agreementId });
    const kfsHash = kfsRes.json?.kfs?.hash;
    rec.step('BORROWER_READ_KFS', kfsRes.status === 200 && typeof kfsHash === 'string', { status: kfsRes.status });
    const tampered = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, borrower.token, { expectedContentHash: 'f'.repeat(64), kfsHash }, { id: agreementId });
    rec.step('ACCEPT_WITH_TAMPERED_HASH_REFUSED', tampered.status >= 400 && tampered.json?.code !== 'KFS_ACKNOWLEDGEMENT_REQUIRED', { status: tampered.status, code: tampered.json?.code });
    const noKfs = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, borrower.token, { expectedContentHash: contentHash }, { id: agreementId });
    rec.step('SIGN_WITHOUT_KFS_REFUSED', noKfs.status === 400 && noKfs.json?.code === 'KFS_ACKNOWLEDGEMENT_REQUIRED', { status: noKfs.status, code: noKfs.json?.code });

    const bAcc = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, borrower.token, { expectedContentHash: contentHash, kfsHash }, { id: agreementId });
    rec.step('BORROWER_ACCEPTED', bAcc.status === 200, { status: bAcc.status, error: bAcc.json?.error });

    const crossed = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, lenders[0].token, { expectedContentHash: contentHash, commitmentId: commitmentIds[1] }, { id: agreementId });
    rec.step('LENDER_USING_ANOTHER_LENDERS_COMMITMENT_REFUSED', crossed.status >= 400, { status: crossed.status, code: crossed.json?.code });

    if (options.lenderRejects) {
      // Lender B declines the agreement: it must terminate and never reach pre-disbursement.
      const rj = await call(rejectAgreement, `/api/v1/agreements/${agreementId}/reject`, lenders[1].token, { rejectionReason: `UAT ${rec.tag}: lender declines the final terms.` }, { id: agreementId });
      const after = (await db.query('SELECT status, is_pre_disbursement_ready FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
      rec.step('LENDER_REJECTION_RECORDED', rj.status === 200 && after?.status === 'REJECTED', { httpStatus: rj.status, ...after, error: rj.json?.error });
      const late = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, lenders[0].token, { expectedContentHash: contentHash, commitmentId: commitmentIds[0] }, { id: agreementId });
      rec.step('ACCEPT_AFTER_REJECTION_REFUSED', late.status >= 400, { status: late.status, code: late.json?.code });
      await call(agreementReadiness, `/api/v1/agreements/${agreementId}/readiness`, maker.token, {}, { id: agreementId });
      const fin = (await db.query('SELECT status, is_pre_disbursement_ready FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
      rec.step('REJECTED_AGREEMENT_NOT_PRE_DISBURSEMENT_READY', fin?.is_pre_disbursement_ready === false && fin?.status === 'REJECTED', fin);
      throw new StopFlow();
    }

    for (const [i, lender] of lenders.entries()) {
      const la = await call(acceptAgreement, `/api/v1/agreements/${agreementId}/accept`, lender.token, { expectedContentHash: contentHash, commitmentId: commitmentIds[i] }, { id: agreementId });
      rec.step(`LENDER_${'AB'[i]}_ACCEPTED`, la.status === 200, { status: la.status, error: la.json?.error });
    }

    const st = (await db.query('SELECT status, borrower_accepted, all_parties_accepted, accepted_lenders_count FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
    rec.step('ALL_PARTIES_ACCEPTED', st?.all_parties_accepted === true, st);

    // ---- 5. Pre-disbursement readiness (disbursement itself stays locked in sandbox) -------------------------
    const rd = await call(agreementReadiness, `/api/v1/agreements/${agreementId}/readiness`, maker.token, {}, { id: agreementId });
    const report = rd.json?.report || rd.json?.readiness || rd.json;
    const final = (await db.query('SELECT status, is_pre_disbursement_ready FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
    rec.step('PRE_DISBURSEMENT_READINESS_EVALUATED', rd.status === 200, {
      status: rd.status, agreementStatus: final?.status, isPreDisbursementReady: final?.is_pre_disbursement_ready,
      blockers: (report?.blockers || report?.report?.blockers || []).slice?.(0, 6), error: rd.json?.error,
    });
    const disbursementLocked = (process.env.LIVE_DISBURSEMENT_ENABLED || 'false').toLowerCase() !== 'true';
    rec.step('DISBURSEMENT_REMAINS_LOCKED', disbursementLocked, { LIVE_DISBURSEMENT_ENABLED: process.env.LIVE_DISBURSEMENT_ENABLED || 'unset' });
    if (options.onReady && final?.status === 'PRE_DISBURSEMENT_READY') {
      await options.onReady({ db, rec, borrower, lenders, maker, checker, agreementId, commitmentIds });
    }
  } catch (err: any) {
    if (err instanceof StopFlow) return finish(db, rec);
    rec.step('UNEXPECTED_ERROR', false, String(err?.message || err).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>'));
  }
  return finish(db, rec);
}

class StopFlow extends Error {}

async function finish(db: any, rec: UatRecorder): Promise<Phase60Result> {
  const cleanup = await disableUatData(db, rec);
  return { tag: rec.tag, outcome: rec.outcome, steps: rec.steps, cleanup };
}
