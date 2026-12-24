// =============================================================================
// Phase 80: Deepvue hosted identity workflow → Bankscart KYC decision.
//
// A completed workflow run is turned into the SAME ADR-001 identity decision the onboarding
// submit makes (IdentityVerificationService: identity_records + identity_verification_decisions +
// one KYC_REVIEW compliance case per participant), then the single KYC finalisation rule
// (finalizeKycDecision, with sanctions / PEP screening on the verified name) moves the onboarding
// application to KYC_VERIFIED or KYC_REVIEW_REQUIRED.
//
// - Bankscart applies its own rules; Deepvue's "approve/review" decision is not trusted on its own.
// - Each run is processed exactly once: an atomic claim on identity_workflow_runs, so polling and the
//   webhook can race safely. A failed attempt releases the claim and is retried on the next sync.
// - Personal values never go to logs. Stored check data keeps outcomes and scores only; the verified
//   identity is stored through IdentityVerificationService (PAN encrypted + blind index, Aadhaar last 4,
//   district/state address only). Images, PDFs, raw payloads and hosted links are never stored.
// - Financial operations stay sandbox; this only decides identity (KYC).
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../../db/client';
import { StructuredLogger } from '../../infra/structured-logger';
import { SecurityCrypto } from '../../security/crypto';
import { AmlComplianceEngine } from '../../compliance/screening';
import { OnboardingLifecycleManager, type ApplicationType } from '../../onboarding/lifecycle';
import { finalizeKycDecision } from '../../onboarding/kyc-finalization';
import { ProviderError } from '../../providers/provider-http';
import type { DeepvueWorkflowsClient, WorkflowCheck, WorkflowRun } from '../providers/deepvue/deepvue-workflows-client';
import {
  IdentityVerificationService,
  IDENTITY_POLICY,
  type IdentityCheck,
  type IdentityVerificationOutcome,
  type PrefetchedIdentityEvidence,
} from './identity-verification-service';
import { nameMatchScore } from './name-match';
import { getIdentityProvider } from './provider-registry';
import type { AadhaarEDocumentResult, FaceMatchResult, PanDetailedResult } from './types';

/** Check data fields kept in identity_workflow_runs.checks: outcomes and scores, never personal values. */
export const SAFE_CHECK_FIELDS = new Set([
  'outcome_class',
  'is_live',
  'score',
  'confidence',
  'match',
  'liveness',
  'account_exists',
  'account_state',
  'consent_status',
]);

/** Staff roles that may re-check a PAN (also need RECOMMEND_KYC_CASE). */
export const PAN_RECHECK_ROLES = ['KYC_OFFICER', 'COMPLIANCE', 'ADMIN'] as const;
export const PAN_RECHECK_LIMITS = { perParticipantPerDay: 3, perStaffPerHour: 20 } as const;

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

type Db = any;

export interface WorkflowIdentityMapping {
  panNumber: string | null;
  evidence: PrefetchedIdentityEvidence;
}

export interface WorkflowKycResult {
  processed: boolean;
  skipped?: 'NOT_FOUND' | 'NOT_COMPLETED' | 'ALREADY_PROCESSED' | 'CLAIMED_ELSEWHERE';
  decision?: 'AUTO_VERIFIED' | 'EXCEPTION';
  reasons?: string[];
  kycStatus?: string;
  decisionId?: number;
  complianceCaseId?: string | null;
}

// ---------------------------------------------------------------------------------------------
// Mapping helpers (pure)
// ---------------------------------------------------------------------------------------------

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const truthy = (v: unknown): boolean | null => {
  if (typeof v === 'boolean') return v;
  const s = str(v)?.toLowerCase();
  if (!s) return null;
  if (['true', 'yes', 'y', 'linked', 'successful', 'success', 'valid', 'active', '1'].includes(s)) return true;
  if (['false', 'no', 'n', 'not linked', 'not_linked', 'unlinked', 'failed', 'invalid', '0'].includes(s)) return false;
  return null;
};

/** Normalises DD-MM-YYYY, DD/MM/YYYY and YYYY-MM-DD to YYYY-MM-DD; anything else → null. */
export function normaliseDob(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})[-/.](\d{2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function normaliseGender(v: unknown): 'MALE' | 'FEMALE' | 'OTHER' | undefined {
  const s = str(v)?.toUpperCase();
  if (!s) return undefined;
  if (s === 'M' || s === 'MALE') return 'MALE';
  if (s === 'F' || s === 'FEMALE') return 'FEMALE';
  if (s === 'T' || s === 'O' || s === 'OTHER' || s === 'TRANSGENDER') return 'OTHER';
  return undefined;
}

function check(run: WorkflowRun, key: string): WorkflowCheck | undefined {
  return (run.checks || []).find((c) => c.key === key);
}
const data = (c?: WorkflowCheck): Record<string, unknown> => (c?.data && typeof c.data === 'object' ? (c.data as Record<string, unknown>) : {});
const passed = (c?: WorkflowCheck) => String(c?.status || '').toLowerCase() === 'passed';
const sourceProblem = (c?: WorkflowCheck) => /source|error|unavail|timeout|down|retry|review/i.test(String(data(c).outcome_class || c?.status || ''));

/** District / state only (Aadhaar address is not stored in full). */
function addressSummary(v: unknown): string | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const a = v as Record<string, unknown>;
  const parts = [str(a.dist) || str(a.district), str(a.state)].filter(Boolean) as string[];
  return parts.length ? parts.join(', ').slice(0, 120) : undefined;
}

function panFromWorkflow(run: WorkflowRun): { result: PanDetailedResult; panNumber: string | null } {
  const c = check(run, 'pan_plus');
  const d = data(c);
  const ref = `DEEPVUE-PILOT:workflow:${run.id}`.slice(0, 80);
  const mode = 'SANDBOX' as const;
  const panNumber = (str(d.pan_number) || str(d.pan) || str(d.id_number) || '').toUpperCase();
  if (passed(c) && PAN_PATTERN.test(panNumber)) {
    const statusRaw = (str(d.status) || str(d.pan_status) || '').toUpperCase();
    const panStatus = /INOPERATIVE/.test(statusRaw)
      ? 'INOPERATIVE'
      : /DEACTIV|DELETED|FAKE|INVALID/.test(statusRaw)
        ? 'DEACTIVATED'
        : 'ACTIVE'; // Deepvue passed the PAN: a valid, operative PAN unless it says otherwise
    const category = (str(d.category) || str(d.pan_type) || str(d.holder_type) || '').toUpperCase();
    const holderType = !category ? 'INDIVIDUAL' : /INDIVIDUAL|PERSON|^P$/.test(category) ? 'INDIVIDUAL' : 'NON_INDIVIDUAL';
    const linked = truthy(d.aadhaar_linked) ?? truthy(d.aadhaar_seeding_status) ?? truthy(d.aadhaar_link_status);
    return {
      panNumber,
      result: {
        status: 'FOUND',
        panStatus: panStatus as PanDetailedResult['panStatus'],
        holderType,
        nameOnPan: str(d.full_name) || str(d.name) || str(d.name_as_per_pan) || str(d.registered_name) || undefined,
        dateOfBirth: normaliseDob(d.dob ?? d.date_of_birth) || undefined,
        aadhaarSeeded: linked === null ? undefined : linked,
        providerReference: ref,
        mode,
      },
    };
  }
  const failedForSure = String(c?.status || '').toLowerCase() === 'failed' && !sourceProblem(c);
  return { panNumber: null, result: { status: failedForSure ? 'NOT_FOUND' : 'UNAVAILABLE', providerReference: ref, mode } };
}

function aadhaarFromWorkflow(run: WorkflowRun): AadhaarEDocumentResult {
  const c = check(run, 'digilocker_eaadhaar');
  const d = data(c);
  const token = data(check(run, 'digilocker_access_token'));
  if (!c) return { status: 'UNAVAILABLE', mode: 'SANDBOX' };
  if (!passed(c)) return { status: sourceProblem(c) ? 'UNAVAILABLE' : 'NOT_AVAILABLE', mode: 'SANDBOX' };
  const digits = String(d.aadhaar_masked || '').replace(/\D/g, '');
  return {
    status: 'RETRIEVED',
    issuedViaDigiLocker: true,
    aadhaarLast4: digits.length >= 4 ? digits.slice(-4) : undefined,
    fullName: str(d.name) || str(token.name) || undefined,
    dateOfBirth: normaliseDob(d.dob) || normaliseDob(token.dob) || undefined,
    gender: normaliseGender(d.gender ?? token.gender),
    addressSummary: addressSummary(d.address),
    mode: 'SANDBOX',
  };
}

function faceFromWorkflow(run: WorkflowRun): FaceMatchResult | null {
  const face = check(run, 'face_match');
  const live = check(run, 'liveness_check');
  if (!face) return { status: 'UNAVAILABLE', mode: 'SANDBOX' };
  const fd = data(face);
  if (!passed(face) && sourceProblem(face)) return { status: 'UNAVAILABLE', mode: 'SANDBOX' };
  const raw = typeof fd.confidence === 'number' ? fd.confidence : Number(str(fd.confidence));
  const confidence = Number.isFinite(raw) ? (raw <= 1 ? raw * 100 : raw) : null;
  const matched = passed(face) && fd.match !== false && truthy(fd.match) !== false;
  // Deepvue passed the match without a confidence value → treated as a full match; any doubt → 0.
  const score = matched ? Math.round(Math.min(100, Math.max(0, confidence ?? 100))) : 0;
  const livenessPassed = passed(live) && data(live).is_live !== false && truthy(data(live).is_live) !== false && fd.liveness !== false;
  return { status: 'MATCHED', score, livenessPassed, mode: 'SANDBOX' };
}

/** Maps a completed run to identity evidence plus Bankscart's bank / profile checks. Pure. */
export function mapWorkflowRun(run: WorkflowRun, profileName: string | null): WorkflowIdentityMapping {
  const { result: pan, panNumber } = panFromWorkflow(run);
  const aadhaar = aadhaarFromWorkflow(run);
  const face = faceFromWorkflow(run);
  const additionalChecks: IdentityCheck[] = [];
  const add = (id: IdentityCheck['id'], pass: boolean, reasonCode: string, detail: string) =>
    additionalChecks.push({ id, outcome: pass ? 'PASS' : 'FAIL', ...(pass ? {} : { reasonCode }), detail });

  const bank = check(run, 'penny_drop');
  const bd = data(bank);
  const state = String(bd.account_state || '');
  const bankOk = passed(bank) && bd.account_exists !== false && truthy(bd.account_exists) !== false && !/close|frozen|inactive|dormant|block/i.test(state);
  add(
    'BANK_ACCOUNT_VERIFIED',
    bankOk,
    !bank || (!passed(bank) && sourceProblem(bank)) ? 'BANK_CHECK_UNAVAILABLE' : 'BANK_ACCOUNT_NOT_VERIFIED',
    bankOk ? 'Penny drop: account exists and is active' : `Penny drop: ${bank ? String(bank.status) : 'not performed'}`
  );

  const referenceName = aadhaar.status === 'RETRIEVED' ? aadhaar.fullName : pan.nameOnPan;
  const bankName = str(bd.name_at_bank_cleaned) || str(bd.name_at_bank);
  const bankScore = bankName && referenceName ? nameMatchScore(referenceName, bankName) : 0;
  add(
    'BANK_NAME_MATCH',
    bankScore >= IDENTITY_POLICY.NAME_MATCH_MIN_SCORE,
    bankName ? 'NAME_MISMATCH_BANK' : 'BANK_NAME_UNAVAILABLE',
    bankName ? `Bank account name vs verified name score ${bankScore} (minimum ${IDENTITY_POLICY.NAME_MATCH_MIN_SCORE})` : 'Bank did not return an account holder name'
  );

  if (profileName && referenceName) {
    const s = nameMatchScore(profileName, referenceName);
    add('PROFILE_NAME_MATCH', s >= IDENTITY_POLICY.NAME_MATCH_MIN_SCORE, 'NAME_MISMATCH_PROFILE', `Profile name vs verified name score ${s} (minimum ${IDENTITY_POLICY.NAME_MATCH_MIN_SCORE})`);
  }

  return {
    panNumber,
    evidence: {
      pan,
      aadhaar,
      face,
      additionalChecks,
      mode: (process.env.FINANCIAL_ENVIRONMENT || 'sandbox').toLowerCase() === 'production' ? 'PRODUCTION' : 'SANDBOX',
      dobRequiredOnPan: false,
    },
  };
}

/** Check list as stored: outcomes and scores only. */
export function safeChecks(checks: WorkflowCheck[] | undefined): WorkflowCheck[] {
  return (Array.isArray(checks) ? checks : []).slice(0, 50).map((c) => {
    const out: WorkflowCheck = { key: String(c.key).slice(0, 64), label: String(c.label).slice(0, 120), status: String(c.status).slice(0, 24) };
    const d = data(c);
    const kept: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(d)) {
      if (!SAFE_CHECK_FIELDS.has(k)) continue;
      if (typeof v === 'boolean' || typeof v === 'number' || (typeof v === 'string' && v.length <= 40)) kept[k] = v;
    }
    if (Object.keys(kept).length) out.data = kept;
    return out;
  });
}

// ---------------------------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------------------------

async function profileNameOf(db: Db, participantId: string): Promise<string | null> {
  try {
    const r = await db.query(
      `SELECT first_name, middle_name, last_name FROM customer_profiles WHERE participant_id = $1 LIMIT 1;`,
      [participantId]
    );
    const p = r.rows[0];
    if (!p) return null;
    const n = [p.first_name, p.middle_name, p.last_name].filter((x: unknown) => typeof x === 'string' && x.trim()).join(' ').trim();
    return n || null;
  } catch {
    return null;
  }
}

async function applicationTypeOf(db: Db, participantId: string): Promise<ApplicationType> {
  const r = await db.query('SELECT participant_type FROM participants WHERE id = $1;', [participantId]);
  return r.rows[0]?.participant_type === 'BORROWER' ? 'BORROWER_INDIVIDUAL' : 'LENDER_INDIVIDUAL';
}

/** Moves the onboarding application to KYC_IN_PROGRESS (same walk as the onboarding submit). Returns its id/status. */
async function ensureKycInProgress(db: Db, participantId: string): Promise<{ id: number; status: string } | null> {
  const app = await OnboardingLifecycleManager.initiateApplication(Number(participantId), await applicationTypeOf(db, participantId), {}, db);
  const walk: Record<string, string[]> = {
    REGISTRATION_STARTED: ['CONTACT_VERIFICATION_PENDING', 'CONTACT_VERIFIED', 'KYC_PENDING', 'KYC_IN_PROGRESS'],
    CONTACT_VERIFICATION_PENDING: ['CONTACT_VERIFIED', 'KYC_PENDING', 'KYC_IN_PROGRESS'],
    CONTACT_VERIFIED: ['KYC_PENDING', 'KYC_IN_PROGRESS'],
    PROFILE_INCOMPLETE: ['KYC_PENDING', 'KYC_IN_PROGRESS'],
    KYC_PENDING: ['KYC_IN_PROGRESS'],
  };
  for (const next of walk[app.status] || []) {
    await OnboardingLifecycleManager.transitionStatus(app.id, next as any, 'Identity verified online (DigiLocker workflow)', undefined, db);
  }
  const cur = await db.query('SELECT status FROM customer_onboarding_applications WHERE id = $1;', [app.id]);
  return { id: app.id, status: String(cur.rows[0]?.status || app.status) };
}

/** Sanctions + PEP on the verified name, then the single KYC finalisation rule. */
async function finalise(db: Db, participantId: string, idv: IdentityVerificationOutcome, fallbackName: string | null, staffCleared = false): Promise<string> {
  const app = await ensureKycInProgress(db, participantId);
  if (!app) return 'PENDING';
  // Phase 93: a staff re-check closed the last open case, so nobody else would ever move the customer on.
  if (staffCleared && app.status === 'EDD_PENDING') {
    await OnboardingLifecycleManager.transitionStatus(app.id, 'EDD_IN_PROGRESS' as any, 'Identity re-checked by staff', undefined, db);
  } else if (['RESTRICTED', 'SUSPENDED', 'CLOSED', 'EDD_PENDING', 'EDD_IN_PROGRESS'].includes(app.status)) return app.status; // left to staff
  const name = idv.identity?.fullLegalName || fallbackName;
  if (!name) {
    if (app.status !== 'KYC_REVIEW_REQUIRED' && app.status !== 'KYC_VERIFIED') {
      await OnboardingLifecycleManager.transitionStatus(app.id, 'KYC_REVIEW_REQUIRED' as any, 'Compliance review required: verified name unavailable', undefined, db);
    }
    return app.status === 'KYC_VERIFIED' ? 'KYC_VERIFIED' : 'KYC_REVIEW_REQUIRED';
  }
  const pid = Number(participantId);
  const sanctions = await AmlComplianceEngine.screenSanctions(pid, name, db);
  const pep = await AmlComplianceEngine.screenPep(pid, name, false, db);
  const final = await finalizeKycDecision({ applicationId: app.id, participantId: pid, identity: idv, sanctions, pep, eddRequired: false }, db);
  return final.status;
}

export class WorkflowKycProcessor {
  /**
   * Processes a completed run once. `run` may be passed when the caller has just read it from Deepvue
   * (refresh / webhook); otherwise it is re-read with our credentials.
   */
  static async process(runId: string, opts: { db?: Db; client?: DeepvueWorkflowsClient; run?: WorkflowRun } = {}): Promise<WorkflowKycResult> {
    const db = opts.db || (await PostgresConnectionManager.getClient());
    const row = (await db.query('SELECT participant_id, status, kyc_processed_at FROM identity_workflow_runs WHERE run_id = $1;', [runId])).rows[0];
    if (!row) return { processed: false, skipped: 'NOT_FOUND' };
    const status = String(opts.run?.status || row.status || '').toLowerCase();
    if (status !== 'completed') return { processed: false, skipped: 'NOT_COMPLETED' };
    if (row.kyc_processed_at) return { processed: false, skipped: 'ALREADY_PROCESSED' };

    // Atomic claim: only one caller (poll, webhook, page load) processes a run. A stale claim (crash) expires.
    const claim = await db.query(
      `UPDATE identity_workflow_runs SET kyc_processing_started_at = CURRENT_TIMESTAMP, kyc_error = NULL
       WHERE run_id = $1 AND kyc_processed_at IS NULL
         AND (kyc_processing_started_at IS NULL OR kyc_processing_started_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes')
       RETURNING id;`,
      [runId]
    );
    if (claim.rows.length === 0) return { processed: false, skipped: 'CLAIMED_ELSEWHERE' };

    const participantId = String(row.participant_id);
    try {
      let run = opts.run;
      if (!run || !(run.checks || []).some((c) => c.data)) {
        if (!opts.client) throw new ProviderError('WORKFLOW_CLIENT_REQUIRED', 'a workflows client is required to read the run');
        run = await opts.client.getRun(runId, participantId);
      }
      if (run.id !== runId) throw new ProviderError('DEEPVUE_BAD_RESPONSE', 'run response does not match the requested run');

      const profileName = await profileNameOf(db, participantId);
      const mapped = mapWorkflowRun(run, profileName);
      const idv = await IdentityVerificationService.verifyAndRecord(
        { participantId: Number(participantId), pan: mapped.panNumber || '', aadhaarConsent: true, prefetched: mapped.evidence, workflowRunId: runId },
        db
      );
      const kycStatus = await finalise(db, participantId, idv, profileName);

      await db.query(
        `UPDATE identity_workflow_runs SET kyc_processed_at = CURRENT_TIMESTAMP, kyc_decision = $2, kyc_decision_id = $3,
                kyc_reasons = $4::jsonb, kyc_check_results = $5::jsonb, checks = $6::jsonb, kyc_error = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE run_id = $1;`,
        [runId, idv.decision, idv.decisionId, JSON.stringify(idv.exceptionReasons), JSON.stringify(idv.checks), JSON.stringify(safeChecks(run.checks))]
      );
      StructuredLogger.audit('IDENTITY_WORKFLOW_KYC_DECISION', participantId, 'identity_workflow_runs', 'SUCCESS', {
        runId,
        decision: idv.decision,
        reasons: idv.exceptionReasons,
        kycStatus,
        complianceCaseId: idv.complianceCaseId || null,
      });
      return {
        processed: true,
        decision: idv.decision,
        reasons: idv.exceptionReasons,
        kycStatus,
        decisionId: idv.decisionId,
        complianceCaseId: idv.complianceCaseId || null,
      };
    } catch (err) {
      const code = err instanceof ProviderError ? err.code : 'PROCESSING_FAILED';
      await db
        .query('UPDATE identity_workflow_runs SET kyc_processing_started_at = NULL, kyc_error = $2 WHERE run_id = $1;', [runId, String(code).slice(0, 80)])
        .catch(() => undefined);
      StructuredLogger.audit('IDENTITY_WORKFLOW_KYC_DECISION', participantId, 'identity_workflow_runs', 'FAILED', { runId, errorCode: code });
      throw err;
    }
  }

  /**
   * Staff "Re-check PAN": runs the Deepvue PAN check (DEEPVUE_PAN_MODE) for the participant of the latest
   * processed workflow run and re-evaluates the identity decision with the run's DigiLocker, selfie and bank
   * results. A clean result closes the KYC_REVIEW case it was opened for (system closure, recorded), and the
   * KYC finalisation rule then runs; anything else updates the case evidence for maker-checker review.
   */
  static async recheckPan(
    params: { participantId: string; staffUserId: number; staffRole: string; reason: string; pan?: string },
    opts: { db?: Db; client?: DeepvueWorkflowsClient; panLookup?: (pan: string) => Promise<PanDetailedResult> } = {}
  ): Promise<{ panResult: PanDetailedResult['status']; decision: 'AUTO_VERIFIED' | 'EXCEPTION'; reasons: string[]; kycStatus: string; caseClosed: boolean }> {
    const db = opts.db || (await PostgresConnectionManager.getClient());
    if (!(PAN_RECHECK_ROLES as readonly string[]).includes(params.staffRole)) throw new Error('ADMIN_RBAC_DENIED: Only KYC officers, compliance or admin can re-check a PAN.');
    const reason = String(params.reason || '').trim();
    if (reason.length < 10) throw new Error('VALIDATION_ERROR: Give a reason of at least 10 characters.');
    if (!/^\d+$/.test(params.participantId)) throw new Error('VALIDATION_ERROR: Unknown customer.');

    const limits = (
      await db.query(
        `SELECT
           (SELECT COUNT(*)::int FROM identity_pan_rechecks WHERE participant_id = $1 AND created_at > CURRENT_TIMESTAMP - INTERVAL '1 day') AS per_customer,
           (SELECT COUNT(*)::int FROM identity_pan_rechecks WHERE requested_by_user_id = $2 AND created_at > CURRENT_TIMESTAMP - INTERVAL '1 hour') AS per_staff;`,
        [params.participantId, params.staffUserId]
      )
    ).rows[0];
    if (Number(limits.per_customer) >= PAN_RECHECK_LIMITS.perParticipantPerDay || Number(limits.per_staff) >= PAN_RECHECK_LIMITS.perStaffPerHour) {
      throw new Error('RATE_LIMITED: Too many PAN re-checks. Try again later.');
    }

    const runRow = (
      await db.query(
        `SELECT run_id FROM identity_workflow_runs WHERE participant_id = $1 AND status = 'completed' AND kyc_processed_at IS NOT NULL
         ORDER BY completed_at DESC NULLS LAST, id DESC LIMIT 1;`,
        [params.participantId]
      )
    ).rows[0];
    if (!runRow) throw new Error('NOT_FOUND: This customer has no completed online verification to re-check.');

    let pan = String(params.pan || '').trim().toUpperCase();
    if (!pan) {
      const rec = (await db.query('SELECT pan_encrypted FROM identity_records WHERE participant_id = $1;', [params.participantId])).rows[0];
      if (rec?.pan_encrypted) {
        try {
          pan = SecurityCrypto.decrypt(JSON.parse(Buffer.from(rec.pan_encrypted).toString('utf8'))).toUpperCase();
        } catch {
          pan = '';
        }
      }
    }
    if (!PAN_PATTERN.test(pan)) throw new Error('VALIDATION_ERROR: Enter the customer’s PAN (format AAAAA9999A); none is on file.');

    let panRes: PanDetailedResult;
    try {
      if (opts.panLookup) panRes = await opts.panLookup(pan);
      else {
        const email = (await db.query('SELECT email FROM auth_users WHERE participant_id = $1 LIMIT 1;', [params.participantId])).rows[0]?.email || null;
        panRes = await getIdentityProvider({ participantId: Number(params.participantId), participantEmail: email }).verifyPanDetailed(pan);
      }
    } catch {
      panRes = { status: 'UNAVAILABLE', providerReference: 'DEEPVUE-PILOT:recheck', mode: 'SANDBOX' };
    }

    if (!opts.client) throw new ProviderError('WORKFLOW_CLIENT_REQUIRED', 'a workflows client is required to read the run');
    const run = await opts.client.getRun(runRow.run_id, params.participantId);
    const profileName = await profileNameOf(db, params.participantId);
    const mapped = mapWorkflowRun(run, profileName);
    mapped.evidence.pan = panRes;

    const idv = await IdentityVerificationService.verifyAndRecord(
      { participantId: Number(params.participantId), pan, aadhaarConsent: true, prefetched: mapped.evidence, workflowRunId: runRow.run_id },
      db
    );

    let caseClosed = false;
    const kycCase = (
      await db.query(
        `SELECT id, status FROM compliance_cases WHERE participant_id = $1 AND case_type = 'KYC_REVIEW'
           AND status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED') ORDER BY created_at DESC LIMIT 1;`,
        [params.participantId]
      )
    ).rows[0];
    if (kycCase) {
      await db.query(
        `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload) VALUES ($1, 'EVIDENCE_UPDATED', $2, $3);`,
        [kycCase.id, params.staffUserId, JSON.stringify({ source: 'PAN_RECHECK', panResult: panRes.status, decision: idv.decision, reasons: idv.exceptionReasons, notes: reason })]
      );
      // Only a case nobody has recommended on yet is closed by a clean automated re-check.
      if (idv.decision === 'AUTO_VERIFIED' && ['OPEN', 'ASSIGNED'].includes(kycCase.status)) {
        await db.query(`UPDATE compliance_cases SET status = 'CLOSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [kycCase.id]);
        await db.query(
          `INSERT INTO compliance_case_actions (case_id, action_type, performed_by_user_id, action_payload) VALUES ($1, 'CASE_CLOSED', $2, $3);`,
          [kycCase.id, params.staffUserId, JSON.stringify({ source: 'PAN_RECHECK', note: 'All identity checks passed on re-check', notes: reason })]
        );
        caseClosed = true;
      }
    }

    let kycStatus = 'KYC_REVIEW_REQUIRED';
    const openCases = Number(
      (
        await db.query(
          `SELECT COUNT(*)::int AS n FROM compliance_cases WHERE participant_id = $1 AND status IN ('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED');`,
          [params.participantId]
        )
      ).rows[0]?.n || 0
    );
    if (idv.decision === 'AUTO_VERIFIED' && openCases === 0) kycStatus = await finalise(db, params.participantId, idv, profileName, caseClosed);
    else {
      const cur = await db.query(`SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1;`, [params.participantId]);
      kycStatus = String(cur.rows[0]?.status || 'KYC_REVIEW_REQUIRED');
    }

    await db.query(
      `UPDATE identity_workflow_runs SET kyc_decision = $2, kyc_decision_id = $3, kyc_reasons = $4::jsonb, kyc_check_results = $5::jsonb, updated_at = CURRENT_TIMESTAMP
       WHERE run_id = $1;`,
      [runRow.run_id, idv.decision, idv.decisionId, JSON.stringify(idv.exceptionReasons), JSON.stringify(idv.checks)]
    );
    await db.query(
      `INSERT INTO identity_pan_rechecks (participant_id, workflow_run_id, requested_by_user_id, requested_by_role, reason, pan_masked, pan_result, decision, decision_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [params.participantId, runRow.run_id, params.staffUserId, params.staffRole, reason, SecurityCrypto.maskPan(pan), panRes.status, idv.decision, idv.decisionId]
    );
    StructuredLogger.audit('IDENTITY_PAN_RECHECK', params.participantId, 'identity_pan_rechecks', 'SUCCESS', {
      staffUserId: params.staffUserId,
      staffRole: params.staffRole,
      panMasked: SecurityCrypto.maskPan(pan),
      panResult: panRes.status,
      decision: idv.decision,
      reasons: idv.exceptionReasons,
      caseClosed,
      kycStatus,
      ref: crypto.randomBytes(4).toString('hex'),
    });
    return { panResult: panRes.status, decision: idv.decision, reasons: idv.exceptionReasons, kycStatus, caseClosed };
  }

  /** Staff view of a participant's latest processed run (outcomes only). */
  static async staffSummary(db: Db, participantId: string): Promise<any | null> {
    const r = await db.query(
      `SELECT to_jsonb(r) AS j FROM identity_workflow_runs r WHERE participant_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1;`,
      [participantId]
    );
    return r.rows[0]?.j || null;
  }
}

